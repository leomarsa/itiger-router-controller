// itiger-tunnel is the WireGuard end that routers behind CGNAT connect out to.
//
// It runs WireGuard in user space, so the host needs no kernel module, and
// shares its network namespace with the backend, which then reaches each
// router at its tunnel address like any other device. It keeps nothing: the
// backend holds the keys and sends them over a Unix socket.
package main

import (
	"bufio"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/vishvananda/netlink"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun"
)

// 198.18.0.0/15 is set aside for equipment tests. It isn't used on customer
// networks, nor by carriers for CGNAT (100.64.0.0/10).
var (
	prefix   = netip.MustParsePrefix("198.18.0.0/15")
	serverIP = netip.MustParseAddr("198.18.0.1")
)

const mtu = 1280

type Peer struct {
	PublicKey    string `json:"public_key"`
	PresharedKey string `json:"preshared_key"`
	Address      string `json:"address"`
	// Where it was last seen. After a restart the tunnel calls it there, rather
	// than wait up to two minutes for the router to notice.
	Endpoint string `json:"endpoint"`
}

type Config struct {
	PrivateKey string `json:"private_key"`
	Peers      []Peer `json:"peers"`
}

type server struct {
	mu       sync.Mutex
	dev      *device.Device
	started  int64
	key      string
	peers    map[string]Peer
	forwards *forwards
}

func toHex(b64 string) (string, error) {
	b, err := base64.StdEncoding.DecodeString(b64)
	if err != nil || len(b) != 32 {
		return "", errors.New("a key is 32 bytes in base64")
	}
	return hex.EncodeToString(b), nil
}

// apply makes WireGuard match c. Peers that didn't change keep their session.
func (s *server) apply(c Config) error {
	var b strings.Builder
	k, err := toHex(c.PrivateKey)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.key != c.PrivateKey {
		fmt.Fprintf(&b, "private_key=%s\n", k)
	}
	want := map[string]Peer{}
	for _, p := range c.Peers {
		pub, err := toHex(p.PublicKey)
		if err != nil {
			return err
		}
		psk, err := toHex(p.PresharedKey)
		if err != nil {
			return err
		}
		a, err := netip.ParseAddr(p.Address)
		if err != nil || !prefix.Contains(a) || a == serverIP {
			return fmt.Errorf("peer address %q", p.Address)
		}
		at, atErr := netip.ParseAddrPort(p.Endpoint)
		p.Endpoint = ""
		want[p.PublicKey] = p
		if s.peers[p.PublicKey] != p {
			fmt.Fprintf(&b, "public_key=%s\npreshared_key=%s\nreplace_allowed_ips=true\nallowed_ip=%s/32\n", pub, psk, a)
			if atErr == nil {
				fmt.Fprintf(&b, "endpoint=%s\n", at)
			}
		}
	}
	for old := range s.peers {
		if _, ok := want[old]; !ok {
			pub, _ := toHex(old)
			fmt.Fprintf(&b, "public_key=%s\nremove=true\n", pub)
		}
	}
	if b.Len() > 0 {
		if err := s.dev.IpcSet(b.String()); err != nil {
			return err
		}
	}
	s.key, s.peers = c.PrivateKey, want
	return nil
}

type peerStatus struct {
	PublicKey string `json:"public_key"`
	Endpoint  string `json:"endpoint"`
	Handshake int64  `json:"handshake"`
	Rx        int64  `json:"rx"`
	Tx        int64  `json:"tx"`
}

func (s *server) status() ([]*peerStatus, error) {
	raw, err := s.dev.IpcGet()
	if err != nil {
		return nil, err
	}
	out := []*peerStatus{}
	var cur *peerStatus
	for sc := bufio.NewScanner(strings.NewReader(raw)); sc.Scan(); {
		k, v, _ := strings.Cut(sc.Text(), "=")
		if k == "public_key" {
			b, _ := hex.DecodeString(v)
			cur = &peerStatus{PublicKey: base64.StdEncoding.EncodeToString(b)}
			out = append(out, cur)
			continue
		}
		if cur == nil {
			continue
		}
		n, _ := strconv.ParseInt(v, 10, 64)
		switch k {
		case "endpoint":
			cur.Endpoint = v
		case "last_handshake_time_sec":
			cur.Handshake = n
		case "rx_bytes":
			cur.Rx = n
		case "tx_bytes":
			cur.Tx = n
		}
	}
	return out, nil
}

func (s *server) handler() http.Handler {
	m := http.NewServeMux()
	send := func(w http.ResponseWriter, v any, err error) {
		w.Header().Set("Content-Type", "application/json")
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			v = map[string]string{"error": err.Error()}
		}
		json.NewEncoder(w).Encode(v)
	}
	m.HandleFunc("GET /status", func(w http.ResponseWriter, r *http.Request) {
		// The backend restarted and has a new network namespace: exit, and Docker
		// starts this container again inside that one.
		if theirs := r.URL.Query().Get("netns"); theirs != "" {
			if ours, err := os.Readlink("/proc/self/ns/net"); err == nil && ours != theirs {
				log.Fatal("the backend has a new network namespace, restarting to join it")
			}
		}
		p, err := s.status()
		s.mu.Lock()
		n := len(s.peers)
		s.mu.Unlock()
		send(w, map[string]any{"started": s.started, "configured": n, "peers": p, "forwards": s.forwards.list()}, err)
	})
	m.HandleFunc("PUT /config", func(w http.ResponseWriter, r *http.Request) {
		var c Config
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<20)).Decode(&c)
		if err == nil {
			err = s.apply(c)
		}
		send(w, map[string]bool{"ok": true}, err)
	})
	m.HandleFunc("POST /forwards", func(w http.ResponseWriter, r *http.Request) {
		q := &Forward{}
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(q)
		if err == nil {
			err = s.forwards.add(q)
		}
		send(w, q, err)
	})
	m.HandleFunc("DELETE /forwards/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err == nil {
			s.forwards.remove(id)
		}
		send(w, map[string]bool{"ok": true}, err)
	})
	return m
}

func envInt(k string, def int) int {
	v := os.Getenv(k)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		log.Fatalf("%s: not a number", k)
	}
	return n
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func healthcheck(sock string) {
	c := http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Dial: func(_, _ string) (net.Conn, error) { return net.Dial("unix", sock) }}}
	r, err := c.Get("http://tunnel/status")
	if err != nil || r.StatusCode != 200 {
		fmt.Fprintln(os.Stderr, "unhealthy", err)
		os.Exit(1)
	}
}

func main() {
	sock := env("TUNNEL_SOCKET", "/run/itiger/tunnel.sock")
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		healthcheck(sock)
		return
	}
	port := envInt("TUNNEL_LISTEN_PORT", 51820)
	fw := &forwards{open: map[int64]*Forward{}, min: envInt("ACCESS_PORT_MIN", 20000), max: envInt("ACCESS_PORT_MAX", 20049),
		cert: env("TLS_CERT", "/certs/server.crt"), key: env("TLS_KEY", "/certs/server.key")}
	if fw.max < fw.min {
		log.Fatal("ACCESS_PORT_MAX is below ACCESS_PORT_MIN")
	}

	t, err := tun.CreateTUN("itiger0", mtu)
	if err != nil {
		log.Fatalf("tunnel interface: %v (the container needs NET_ADMIN and /dev/net/tun)", err)
	}
	link, err := netlink.LinkByName("itiger0")
	if err != nil {
		log.Fatal(err)
	}
	addr, _ := netlink.ParseAddr(fmt.Sprintf("%s/%d", serverIP, prefix.Bits()))
	if err := netlink.AddrReplace(link, addr); err != nil {
		log.Fatal(err)
	}
	if err := netlink.LinkSetUp(link); err != nil {
		log.Fatal(err)
	}

	dev := device.NewDevice(&guarded{t, map[uint16]bool{uint16(envInt("NETFLOW_PORT", 2055)): true}}, conn.NewDefaultBind(), &device.Logger{
		Verbosef: device.DiscardLogf,
		Errorf: func(f string, a ...any) {
			// Expected until a router makes its first contact.
			if m := fmt.Sprintf(f, a...); !strings.Contains(m, "no known endpoint") {
				log.Print("wireguard: ", m)
			}
		},
	})
	if err := dev.IpcSet(fmt.Sprintf("listen_port=%d\n", port)); err != nil {
		log.Fatal(err)
	}
	if err := dev.Up(); err != nil {
		log.Fatal(err)
	}
	s := &server{dev: dev, started: time.Now().UnixNano(), peers: map[string]Peer{}, forwards: fw}

	os.Remove(sock)
	ln, err := net.Listen("unix", sock)
	if err != nil {
		log.Fatal(err)
	}
	// Only the backend's container shares this volume; it runs as another user.
	if err := os.Chmod(sock, 0o666); err != nil {
		log.Fatal(err)
	}
	go func() { log.Fatal(http.Serve(ln, s.handler())) }()
	log.Printf("tunnel listening on UDP %d, remote access on TCP %d to %d", port, fw.min, fw.max)

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	select {
	case <-stop:
	case <-dev.Wait():
		log.Fatal("wireguard stopped")
	}
	dev.Close()
}
