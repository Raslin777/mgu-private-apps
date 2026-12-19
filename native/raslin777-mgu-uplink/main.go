package main

import (
	"encoding/json"
	"errors"
	"net"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	wpaDBus     = "fi.w1.wpa_supplicant1"
	connmanDBus = "net.connman"
	socket      = "/run/raslin777-mgu-uplink/status.sock"
)

type point struct {
	SSID   string `json:"ssid"`
	BSSID  string `json:"bssid"`
	Signal int    `json:"signal"`
}

type state struct {
	WiFi struct {
		Enabled               bool
		Link, Backend, Paused string
		Networks              []struct{ SSID string }
	}
}
type response struct {
	Schema    int     `json:"schema"`
	Available bool    `json:"available"`
	Points    []point `json:"points"`
}

func filter(rows []point, names map[string]bool) []point {
	strongest := make(map[string]point)
	for _, p := range rows {
		// A suppressed name may be absent, empty or completely zero-padded.
		// Never invent a name or ask the radio to reveal one.
		if strings.Trim(p.SSID, "\x00") == "" {
			p.SSID = ""
		}
		if (p.SSID != "" && !names[p.SSID]) || p.Signal >= 0 || p.Signal < -110 {
			continue
		}
		mac, err := net.ParseMAC(p.BSSID)
		if err != nil || len(mac) != 6 || mac[0]&1 != 0 || mac.String() == "00:00:00:00:00:00" {
			continue
		}
		p.BSSID = strings.ToUpper(mac.String())
		if old, ok := strongest[p.BSSID]; !ok || p.Signal > old.Signal {
			strongest[p.BSSID] = p
		}
	}
	out := make([]point, 0, len(strongest))
	for _, p := range strongest {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Signal == out[j].Signal {
			return out[i].BSSID < out[j].BSSID
		}
		return out[i].Signal > out[j].Signal
	})
	if len(out) > 64 {
		out = out[:64]
	}
	return out
}

func parseRows(text string) []point {
	var rows []point
	for _, line := range strings.Split(text, "\n") {
		f := strings.SplitN(line, "\t", 5)
		if len(f) != 5 {
			continue
		}
		sig, err := strconv.Atoi(f[2])
		if err == nil {
			rows = append(rows, point{unescape(f[4]), f[0], sig})
		}
	}
	return rows
}

// Read the existing results using a private client socket. No SCAN command.
func cachedWPA() ([]point, error) {
	local := "@raslin777-mgu-uplink-" + strconv.Itoa(os.Getpid())
	c, err := net.DialUnix("unixgram", &net.UnixAddr{Name: local, Net: "unixgram"}, &net.UnixAddr{Name: "/run/mgu-uplink/wpa/wlan1", Net: "unixgram"})
	if err != nil {
		return nil, err
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(time.Second))
	if _, err = c.Write([]byte("SCAN_RESULTS")); err != nil {
		return nil, err
	}
	buf := make([]byte, 65536)
	n, err := c.Read(buf)
	if err != nil {
		return nil, err
	}
	if !strings.HasPrefix(string(buf[:n]), "bssid") {
		return nil, errors.New("results unavailable")
	}
	return parseRows(string(buf[:n])), nil
}

func decodeBSS(m map[string]any) (point, bool) {
	name, _ := prop[[]byte](m, "SSID")
	addr, _ := prop[[]byte](m, "BSSID")
	sig, ok := prop[int16](m, "Signal")
	return point{string(name), net.HardwareAddr(addr).String(), int(sig)}, ok && len(addr) == 6
}

func cachedCar() ([]point, error) {
	bus, err := dialBus(800 * time.Millisecond)
	if err != nil {
		return nil, err
	}
	defer bus.close()
	r, err := bus.call(wpaDBus, "/fi/w1/wpa_supplicant1", wpaDBus, "GetInterface", "s", "wlan0")
	if err != nil || len(r) != 1 {
		return nil, errors.New("no interface")
	}
	path, ok := r[0].(objPath)
	if !ok {
		return nil, errors.New("bad interface")
	}
	props := func(p objPath, kind string) map[string]any {
		v, e := bus.call(wpaDBus, p, "org.freedesktop.DBus.Properties", "GetAll", "s", wpaDBus+"."+kind)
		if e != nil || len(v) != 1 {
			return nil
		}
		m, _ := v[0].(map[string]any)
		return m
	}
	m := props(path, "Interface")
	if m == nil {
		return nil, errors.New("no status")
	}
	end := time.Now().Add(time.Second)
	var rows []point
	for i, b := range paths(m, "BSSs") {
		if i >= 128 || time.Now().After(end) {
			break
		}
		if p, ok := decodeBSS(props(b, "BSS")); ok {
			rows = append(rows, p)
		}
	}
	return rows, nil
}

func snapshot(data []byte, car, own func() ([]point, error)) response {
	empty := response{1, false, []point{}}
	var s state
	if json.Unmarshal(data, &s) != nil {
		return empty
	}
	w := s.WiFi
	if !w.Enabled || w.Paused != "" {
		return empty
	}
	switch w.Link {
	case "idle", "scanning", "connecting", "connected", "online":
	default:
		return empty
	}
	names := map[string]bool{}
	for _, n := range w.Networks {
		names[n.SSID] = true
	}
	var rows []point
	var err error
	switch w.Backend {
	case "car-supplicant":
		rows, err = car()
	case "mgu-wpa":
		rows, err = own()
	default:
		return empty
	}
	if err != nil {
		return empty
	}
	return response{1, true, filter(rows, names)}
}

func serve(c net.Conn, res response) {
	defer c.Close()
	c.SetWriteDeadline(time.Now().Add(500 * time.Millisecond))
	_ = json.NewEncoder(c).Encode(res)
}

// Every connection receives one snapshot. The client cannot send commands.
func main() {
	listener, err := net.Listen("unix", socket)
	if err != nil {
		os.Exit(1)
	}
	defer listener.Close()
	if os.Chmod(socket, 0660) != nil {
		os.Exit(1)
	}
	var last time.Time
	var cached response
	for {
		c, err := listener.Accept()
		if err != nil {
			return
		}
		if time.Since(last) >= 2*time.Second {
			data, _ := os.ReadFile("/run/mgu-uplink/status.json")
			cached = snapshot(data, cachedCar, cachedWPA)
			last = time.Now()
		}
		serve(c, cached)
	}
}
