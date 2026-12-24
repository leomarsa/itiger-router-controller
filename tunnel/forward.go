package main

import (
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/netip"
	"sync"
	"time"
)

// Forward is a temporary public port that leads to a router, or to a device
// behind it. Only one client address may use it.
type Forward struct {
	ID      int64  `json:"id"`
	Port    int    `json:"port"`
	Client  string `json:"client"`
	Target  string `json:"target"` // address:port inside the tunnel
	TLS     bool   `json:"tls"`    // encrypt towards the browser
	Expires int64  `json:"expires"`

	ln    net.Listener
	mu    sync.Mutex
	conns map[net.Conn]struct{}
}

type forwards struct {
	mu        sync.Mutex
	open      map[int64]*Forward
	min, max  int
	cert, key string
}

var errNoPort = errors.New("every remote access port is in use")

func (f *forwards) add(q *Forward) error {
	client, err := netip.ParseAddr(q.Client)
	if err != nil {
		return fmt.Errorf("client: %w", err)
	}
	client = client.Unmap()
	target, err := netip.ParseAddrPort(q.Target)
	if err != nil || !prefix.Contains(target.Addr()) || target.Addr() == serverIP {
		return errors.New("target: must be a router's tunnel address")
	}
	if q.Expires <= time.Now().Unix() {
		return errors.New("expires: already past")
	}
	var conf *tls.Config
	if q.TLS {
		// Read each time, so a renewed certificate is used without a restart.
		c, err := tls.LoadX509KeyPair(f.cert, f.key)
		if err != nil {
			return fmt.Errorf("certificate: %w", err)
		}
		conf = &tls.Config{Certificates: []tls.Certificate{c}, MinVersion: tls.VersionTLS12, NextProtos: []string{"http/1.1"}}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.open[q.ID] != nil {
		return errors.New("id: already open")
	}
	n := f.max - f.min + 1
	first := int(time.Now().UnixNano() % int64(n))
	for i := range n {
		p := f.min + (first+i)%n
		if ln, err := net.Listen("tcp", fmt.Sprintf(":%d", p)); err == nil {
			q.ln, q.Port, q.conns = ln, p, map[net.Conn]struct{}{}
			break
		}
	}
	if q.ln == nil {
		return errNoPort
	}
	// A device behind the router is reached through a NAT rule on the router
	// that matches the public port, so the target port follows it.
	if target.Port() == 0 {
		target = netip.AddrPortFrom(target.Addr(), uint16(q.Port))
		q.Target = target.String()
	}
	f.open[q.ID] = q
	go q.serve(client, target.String(), conf)
	time.AfterFunc(time.Until(time.Unix(q.Expires, 0)), func() { f.remove(q.ID) })
	return nil
}

func (f *forwards) remove(id int64) {
	f.mu.Lock()
	q := f.open[id]
	delete(f.open, id)
	f.mu.Unlock()
	if q == nil {
		return
	}
	q.ln.Close()
	q.mu.Lock()
	for c := range q.conns {
		c.Close()
	}
	q.mu.Unlock()
}

func (f *forwards) list() []*Forward {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]*Forward, 0, len(f.open))
	for _, q := range f.open {
		out = append(out, q)
	}
	return out
}

func (q *Forward) serve(client netip.Addr, target string, conf *tls.Config) {
	slots := make(chan struct{}, 64)
	for {
		in, err := q.ln.Accept()
		if err != nil {
			return
		}
		from, err := netip.ParseAddrPort(in.RemoteAddr().String())
		if err != nil || from.Addr().Unmap() != client {
			in.Close()
			continue
		}
		select {
		case slots <- struct{}{}:
		default:
			in.Close()
			continue
		}
		q.mu.Lock()
		q.conns[in] = struct{}{}
		q.mu.Unlock()
		go func() {
			defer func() {
				in.Close()
				q.mu.Lock()
				delete(q.conns, in)
				q.mu.Unlock()
				<-slots
			}()
			out, err := net.DialTimeout("tcp", target, 10*time.Second)
			if err != nil {
				log.Printf("access %d: %v", q.ID, err)
				return
			}
			defer out.Close()
			front := in
			if conf != nil {
				front = tls.Server(in, conf)
			}
			join(front, out)
		}()
	}
}

// join copies both ways until both sides finish, or nothing has passed in one
// direction for ten minutes.
func join(a, b net.Conn) {
	var wg sync.WaitGroup
	cp := func(dst, src net.Conn) {
		defer wg.Done()
		buf := make([]byte, 32<<10)
		for {
			src.SetReadDeadline(time.Now().Add(10 * time.Minute))
			n, err := src.Read(buf)
			if n > 0 {
				if _, e := dst.Write(buf[:n]); e != nil {
					src.Close()
					return
				}
			}
			if err != nil {
				if w, ok := dst.(interface{ CloseWrite() error }); ok && err == io.EOF {
					w.CloseWrite()
				} else {
					dst.Close()
				}
				return
			}
		}
	}
	wg.Add(2)
	go cp(a, b)
	go cp(b, a)
	wg.Wait()
}
