package main

import (
	"encoding/binary"
	"net/netip"

	"golang.zx2c4.com/wireguard/tun"
)

// guarded wraps the TUN device and decides what routers may send us.
//
// The manager opens every connection, so from the tunnel only replies are
// expected: a router (or whoever broke into one) can't open a connection to
// the manager, to the databases beside it or to another customer's router.
// It is stateless on purpose: a TCP packet that starts a connection is
// dropped, and one that doesn't is useless without a socket waiting for it.
type guarded struct {
	tun.Device
	udpPorts map[uint16]bool
}

func (g *guarded) Write(bufs [][]byte, offset int) (int, error) {
	keep := make([][]byte, 0, len(bufs))
	for _, b := range bufs {
		if len(b) > offset && allowed(b[offset:], g.udpPorts) {
			keep = append(keep, b)
		}
	}
	if len(keep) == 0 {
		return len(bufs), nil
	}
	if _, err := g.Device.Write(keep, offset); err != nil {
		return 0, err
	}
	return len(bufs), nil
}

const (
	icmp = 1
	tcp  = 6
	udp  = 17
)

func allowed(p []byte, udpPorts map[uint16]bool) bool {
	if len(p) < 20 || p[0]>>4 != 4 {
		return false
	}
	head := int(p[0]&15) * 4
	if head < 20 || len(p) < head {
		return false
	}
	if dst := netip.AddrFrom4([4]byte(p[16:20])); dst != serverIP {
		return false
	}
	// A later fragment has no ports to check, and nothing here needs one.
	if binary.BigEndian.Uint16(p[6:8])&0x1fff != 0 {
		return false
	}
	body := p[head:]
	switch p[9] {
	case tcp:
		// SYN without ACK is a new connection.
		return len(body) >= 20 && body[13]&0x12 != 0x02
	case udp:
		return len(body) >= 8 && udpPorts[binary.BigEndian.Uint16(body[2:4])]
	case icmp:
		// Echo reply, unreachable, time exceeded.
		return len(body) >= 8 && (body[0] == 0 || body[0] == 3 || body[0] == 11)
	}
	return false
}
