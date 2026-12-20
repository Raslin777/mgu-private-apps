package main

import (
	"encoding/json"
	"io"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	scanSocket    = "/run/raslin777-mgu-uplink/scan.sock"
	uidMap        = "/var/opt/public/oap/oap_12201/security/uids.txt"
	uplinkStatus  = "/run/mgu-uplink/status.json"
	uplinkControl = "/run/mgu-uplink/ctl.sock"
)

// The status feed is shared by the OAP group. Only the installed Signal Watch
// may request a scan. Recheck the mapping on every connection after updates.
func isSignalWatch(uid uint32, mapping []byte) bool {
	if uid == 0 {
		return false
	}
	var found bool
	for _, line := range strings.Split(string(mapping), "\n") {
		key, name, ok := strings.Cut(strings.TrimSpace(line), "=")
		if !ok {
			continue
		}
		id, err := strconv.ParseUint(strings.TrimSpace(key), 10, 32)
		match := err == nil && uint32(id) == uid
		app := strings.TrimSpace(name) == "signal_watch"
		if match != app {
			return false
		}
		if match {
			found = true
		}
	}
	return found
}

func authorized(c *net.UnixConn) bool {
	raw, err := c.SyscallConn()
	if err != nil {
		return false
	}
	var peer *syscall.Ucred
	var sockErr error
	if err := raw.Control(func(fd uintptr) {
		peer, sockErr = syscall.GetsockoptUcred(int(fd), syscall.SOL_SOCKET, syscall.SO_PEERCRED)
	}); err != nil || sockErr != nil || peer == nil {
		return false
	}
	mapping, err := os.ReadFile(uidMap)
	return err == nil && isSignalWatch(peer.Uid, mapping)
}

// Use the manager's normal one-shot operation. Never forward input from an
// app, control the adapter directly, or return the manager's raw error text.
func requestScan(c net.Conn) bool {
	defer c.Close()
	if err := c.SetDeadline(time.Now().Add(2 * time.Second)); err != nil {
		return false
	}
	if _, err := io.WriteString(c, "{\"op\":\"wifi-scan\"}\n"); err != nil {
		return false
	}
	var reply struct {
		OK bool `json:"ok"`
	}
	return json.NewDecoder(io.LimitReader(c, 4096)).Decode(&reply) == nil && reply.OK
}

func scanOnce() bool {
	c, err := net.DialTimeout("unix", uplinkControl, 500*time.Millisecond)
	return err == nil && requestScan(c)
}

type scanGate struct{ last time.Time }

func (g *scanGate) refresh(now time.Time, data []byte, request func() bool) string {
	var s state
	if json.Unmarshal(data, &s) != nil {
		return "unavailable"
	}
	w := s.WiFi
	// wifi.scanning stays true for eight seconds after a request. It is
	// a UI hint, not the interface's actual link state.
	if !w.Enabled || w.Paused != "" || (w.Backend != "mgu-wpa" && w.Backend != "car-supplicant") {
		return "idle"
	}
	switch w.Link {
	case "idle", "connected", "online":
		// The manager accepts refresh requests before a network is joined.
	case "scanning":
		return "waiting"
	default:
		return "idle"
	}
	// Debounce reopens. Allow scheduling jitter between five-second ticks.
	if !g.last.IsZero() && now.Sub(g.last) < 4500*time.Millisecond {
		return "waiting"
	}
	g.last = now
	if !request() {
		return "unavailable"
	}
	return "requested"
}

// One connection from the foreground dashboard means at most one refresh.
// There is no background scan loop or command parser. Service the requests
// serially and independently from the existing data socket.
func serveScanRequests() {
	ln, err := net.ListenUnix("unix", &net.UnixAddr{Name: scanSocket, Net: "unix"})
	if err != nil {
		log.Print("scan listener unavailable")
		return
	}
	defer ln.Close()
	if err := os.Chmod(scanSocket, 0660); err != nil {
		log.Print("scan listener permissions unavailable")
		return
	}
	var gate scanGate
	for {
		c, err := ln.AcceptUnix()
		if err != nil {
			return
		}
		result := "denied"
		if authorized(c) {
			data, _ := os.ReadFile(uplinkStatus)
			result = gate.refresh(time.Now(), data, scanOnce)
		}
		c.SetWriteDeadline(time.Now().Add(250 * time.Millisecond))
		io.WriteString(c, result+"\n")
		c.Close()
	}
}
