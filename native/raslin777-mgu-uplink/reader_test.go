package main

import (
	"encoding/json"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"
)

func TestFeed(t *testing.T) {
	data := []byte("{\"wifi\":{\"enabled\":true,\"link\":\"idle\",\"backend\":\"mgu-wpa\",\"networks\":[{\"ssid\":\"Desk WiFi\"}]}}")
	rows := parseRows("bssid / frequency / signal level / flags / ssid\n00:11:22:aa:bb:ff\t2412\t-69\t[ESS]\tDesk\\x20WiFi\n00:11:22:aa:bb:ff\t2412\t-49\t[ESS]\tDesk\\x20WiFi\n10:11:22:aa:bb:ee\t5180\t-55\t[ESS]\tDesk\\x20WiFi\n00:01:02:03:04:05\t2412\t-25\t[ESS]\tOther\n")
	own := func() ([]point, error) { return rows, nil }
	never := func() ([]point, error) { t.Fatal("unexpected radio read"); return nil, nil }
	result := snapshot(data, never, own)
	if !result.Available || len(result.Points) != 3 || result.Points[0].SSID != "Other" || result.Points[1] != (point{"Desk WiFi", "00:11:22:AA:BB:FF", -49, nil}) {
		t.Fatal(result)
	}
	a, b := net.Pipe()
	defer a.Close()
	a.SetReadDeadline(time.Now().Add(time.Second))
	go serve(b, result)
	var got response
	if err := json.NewDecoder(a).Decode(&got); err != nil || len(got.Points) != 3 || got.Schema != 1 {
		t.Fatal(err, got)
	}
	var state state
	json.Unmarshal(data, &state)
	state.WiFi.Backend = "car-supplicant"
	data, _ = json.Marshal(state)
	if !snapshot(data, own, never).Available {
		t.Fatal("car backend")
	}
	state.WiFi.Paused = "carplay"
	data, _ = json.Marshal(state)
	if snapshot(data, never, never).Available {
		t.Fatal("paused")
	}
	state.WiFi.Paused = ""
	state.WiFi.Enabled = false
	data, _ = json.Marshal(state)
	if snapshot(data, never, never).Available || snapshot(nil, never, never).Available {
		t.Fatal("off or missing")
	}
}

func TestDBus(t *testing.T) {
	props := map[string]any{"SSID": dbusVariant{"ay", []byte("Office")}, "BSSID": dbusVariant{"ay", []byte{0, 17, 34, 0xaa, 0xbb, 0xcc}}, "Signal": dbusVariant{"n", int16(-55)}}
	p, ok := decodeBSS(props)
	if !ok || p.BSSID != "00:11:22:aa:bb:cc" || p.Signal != -55 || p.SSID != "Office" {
		t.Fatal(p)
	}
	if p.Age != nil {
		t.Fatal("invented an age")
	}
	for _, age := range []uint32{0, 1, 120} {
		props["Age"] = dbusVariant{"u", age}
		p, ok := decodeBSS(props)
		data, _ := json.Marshal(p)
		if !ok || p.Age == nil || *p.Age != age || !strings.Contains(string(data), fmt.Sprintf(`"age":%d`, age)) {
			t.Fatal(string(data))
		}
	}
	delete(props, "BSSID")
	if _, ok := decodeBSS(props); ok {
		t.Fatal("missing address")
	}
	for _, addr := range []string{"", "xx", "ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00", "00:11:22:33:44:55:66:77"} {
		if len(filter([]point{{"Office", addr, -60, nil}})) > 0 {
			t.Fatal(addr)
		}
	}
}

func TestNoStoreNames(t *testing.T) {
	var s state
	s.WiFi.Enabled = true
	s.WiFi.Link = "idle"
	s.WiFi.Backend = "mgu-wpa"
	data, _ := json.Marshal(s)
	cache := func() ([]point, error) {
		return parseRows("00:11:22:ff:00:01\t2412\t-45\t[ESS]\t\n" +
			"00:11:22:ff:00:02\t2437\t-65\t[ESS]\t\\x00\\x00\n" +
			"00:11:22:ff:00:02\t2437\t-80\t[ESS]\t\n" +
			"00:11:22:ff:00:03\t2437\t-33\t[ESS]\tUnlisted\n"), nil
	}
	got := snapshot(data, nil, cache)
	if !got.Available || len(got.Points) != 3 || got.Points[0].SSID != "Unlisted" || got.Points[2] != (point{"", "00:11:22:FF:00:02", -65, nil}) {
		t.Fatal(got)
	}
	s.WiFi.Backend = "car-supplicant"
	data, _ = json.Marshal(s)
	car := func() ([]point, error) {
		p, ok := decodeBSS(map[string]any{"BSSID": dbusVariant{"ay", []byte{0, 17, 34, 51, 68, 85}}, "Signal": dbusVariant{"n", int16(-55)}})
		if !ok {
			t.Fatal("hidden D-Bus row lost")
		}
		return []point{p}, nil
	}
	if got := snapshot(data, car, nil); len(got.Points) != 1 || got.Points[0].SSID != "" {
		t.Fatal(got)
	}
}

func TestWeakReadings(t *testing.T) {
	rows := parseRows("00:11:22:ff:00:01\t2412\t-127\t[ESS]\t\n" +
		"00:11:22:ff:00:02\t2412\t-111\t[ESS]\tWeak\n" +
		"00:11:22:ff:00:03\t2412\t0\t[ESS]\tMissing\n" +
		"00:11:22:ff:00:04\t2412\tbad\t[ESS]\tInvalid\n")
	for i := 0; i < 512; i++ {
		rows = append(rows, point{"Nearby", fmt.Sprintf("02:11:22:33:%02x:%02x", i/256, i%256), -62, nil})
	}
	got := filter(rows)
	if len(got) != 514 || got[512].Signal != -111 || got[513].Signal != -127 || got[513].SSID != "" {
		t.Fatal("missing weak cache rows", len(got))
	}
}

func TestAddressOnly(t *testing.T) {
	rows := parseRows("02:11:22:33:44:01\t2412\t-72\t[ESS]\r\n" +
		"02:11:22:33:44:02\t2412\t-80\n" +
		"02:11:22:33:44:03\n" +
		"02:11:22:33:44:02\n" +
		"02:11:22:33:44:04\t2412\t\t[ESS]\t\r\n")
	p, ok := decodeBSS(map[string]any{"BSSID": dbusVariant{"ay", []byte{2, 17, 34, 51, 68, 5}}})
	if !ok {
		t.Fatal("missing D-Bus address")
	}
	got := filter(append(rows, p))
	if len(got) != 5 || got[0].Signal != -72 || got[1].Signal != -80 || got[4].BSSID != "02:11:22:33:44:05" {
		t.Fatal(got)
	}
	data, _ := json.Marshal(got[4])
	if string(data) != `{"ssid":"","bssid":"02:11:22:33:44:05"}` {
		t.Fatal(string(data))
	}
}
