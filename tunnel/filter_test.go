package main

import "testing"

func packet(dst [4]byte, proto, flags byte, port uint16) []byte {
	p := make([]byte, 40)
	p[0], p[9] = 0x45, proto
	copy(p[12:], []byte{198, 18, 0, 9})
	copy(p[16:], dst[:])
	p[22], p[23] = byte(port>>8), byte(port)
	p[33] = flags
	return p
}

func TestAllowed(t *testing.T) {
	me := [4]byte{198, 18, 0, 1}
	udpPorts := map[uint16]bool{2055: true}
	frag := packet(me, tcp, 0x10, 80)
	frag[7] = 1
	echo := packet(me, icmp, 0, 0)
	ping := packet(me, icmp, 0, 0)
	ping[20] = 8
	v6 := packet(me, tcp, 0x10, 80)
	v6[0] = 0x60
	for _, c := range []struct {
		name string
		p    []byte
		want bool
	}{
		{"SYN+ACK is a reply", packet(me, tcp, 0x12, 5000), true},
		{"ACK is a reply", packet(me, tcp, 0x10, 5000), true},
		{"RST is a reply", packet(me, tcp, 0x04, 5000), true},
		{"SYN opens a connection", packet(me, tcp, 0x02, 3001), false},
		{"SYN+FIN opens one too", packet(me, tcp, 0x03, 3001), false},
		{"SYN+ECN opens one too", packet(me, tcp, 0xc2, 3001), false},
		{"another router", packet([4]byte{198, 18, 0, 3}, tcp, 0x10, 80), false},
		{"the database network", packet([4]byte{172, 18, 0, 2}, tcp, 0x10, 5432), false},
		{"NetFlow", packet(me, udp, 0, 2055), true},
		{"other UDP", packet(me, udp, 0, 53), false},
		{"echo reply", echo, true},
		{"echo request", ping, false},
		{"fragment", frag, false},
		{"IPv6", v6, false},
		{"short", []byte{0x45}, false},
		{"empty", nil, false},
	} {
		if got := allowed(c.p, udpPorts); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

func FuzzAllowed(f *testing.F) {
	f.Add(packet([4]byte{198, 18, 0, 1}, tcp, 0x12, 1))
	f.Fuzz(func(t *testing.T, p []byte) { allowed(p, nil) })
}
