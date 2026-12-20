package main

import (
	"bufio"
	"net"
	"testing"
	"time"
)

func TestOnlySignalWatch(t *testing.T) {
	const valid = "12203=other\n12217=signal_watch\r\n"
	if !isSignalWatch(12217, []byte(valid)) {
		t.Fatal("valid mapping denied")
	}
	for _, mapping := range []string{"", "12217=signal_watch_test", "12218=signal_watch",
		valid + "12217=other", valid + "12218=signal_watch", "oops=signal_watch"} {
		if isSignalWatch(12217, []byte(mapping)) {
			t.Fatalf("accepted %q", mapping)
		}
	}
	if isSignalWatch(0, []byte("0=signal_watch")) {
		t.Fatal("accepted root as app")
	}
}

func TestForegroundScans(t *testing.T) {
	for _, backend := range []string{"car-supplicant", "mgu-wpa"} {
		var gate scanGate
		calls := 0
		request := func() bool { calls++; return true }
		status := func(link string) []byte {
			return []byte(`{"wifi":{"enabled":true,"link":"` + link + `","scanning":true,"backend":"` + backend + `"}}`)
		}
		start := time.Unix(10000, 0)
		for i, link := range []string{"idle", "idle", "connected", "online", "idle"} {
			now := start.Add(time.Duration(i) * 5 * time.Second)
			if gate.refresh(now, status(link), request) != "requested" {
				t.Fatal(backend, link, "missed tick", i)
			}
			if gate.refresh(now.Add(time.Second), status(link), request) != "waiting" {
				t.Fatal("duplicate request")
			}
		}
		if calls != 5 {
			t.Fatal(calls)
		}
		for _, link := range []string{"off", "connecting", "unavailable", "failed", "unknown", ""} {
			if gate.refresh(start.Add(time.Minute), status(link), request) != "idle" {
				t.Fatal(link)
			}
		}
		if gate.refresh(start.Add(time.Minute), status("scanning"), request) != "waiting" {
			t.Fatal("scan already in progress")
		}
		for _, bad := range []string{
			`{"wifi":{"enabled":true,"link":"idle","paused":"carplay","backend":"car-supplicant"}}`,
			`{"wifi":{"enabled":false,"link":"idle","backend":"mgu-wpa"}}`,
			`{"wifi":{"enabled":true,"link":"online","paused":"android-auto","backend":"mgu-wpa"}}`,
			`{"wifi":{"enabled":true,"link":"connected","paused":"carplay","backend":"car-supplicant"}}`,
			`{"wifi":{"enabled":false,"link":"connected","backend":"mgu-wpa"}}`,
			`{"wifi":{"enabled":true,"link":"online","backend":"unknown"}}`,
			"bad JSON", "",
		} {
			gate.refresh(start.Add(time.Minute), []byte(bad), request)
		}
		if calls != 5 {
			t.Fatal("scanned in invalid state")
		}
		now := start.Add(2 * time.Minute)
		if gate.refresh(now, status("online"), func() bool { return false }) != "unavailable" {
			t.Fatal("ignored rejection")
		}
		if gate.refresh(now.Add(5*time.Second), status("online"), request) != "requested" || calls != 6 {
			t.Fatal("did not recover")
		}
	}
}

func TestOnlyScanOperation(t *testing.T) {
	for _, tc := range []struct {
		reply string
		ok    bool
	}{
		{`{"ok":true}`, true}, {`{"ok":false,"error":"busy"}`, false}, {"broken", false}, {"", false},
	} {
		client, manager := net.Pipe()
		result := make(chan bool, 1)
		go func() { result <- requestScan(client) }()
		manager.SetDeadline(time.Now().Add(time.Second))
		line, err := bufio.NewReader(manager).ReadString('\n')
		if err != nil || line != "{\"op\":\"wifi-scan\"}\n" {
			t.Fatalf("operation %q: %v", line, err)
		}
		if tc.reply != "" {
			manager.Write([]byte(tc.reply + "\n"))
		}
		manager.Close()
		if got := <-result; got != tc.ok {
			t.Fatalf("reply %q: %t", tc.reply, got)
		}
	}
}
