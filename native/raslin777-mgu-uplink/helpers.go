package main

// From the MGU Store uplink at b744890f, GPL-3.0. See NOTICE.md.
import (
	"bytes"
	"strconv"
	"strings"
)

func prop[T any](m map[string]any, key string) (T, bool) {
	var zero T
	v, ok := m[key].(dbusVariant)
	if !ok {
		return zero, false
	}
	t, ok := v.val.(T)
	return t, ok
}

func paths(m map[string]any, key string) []objPath {
	l, _ := prop[[]any](m, key)
	var out []objPath
	for _, v := range l {
		if p, ok := v.(objPath); ok {
			out = append(out, p)
		}
	}
	return out
}

// unescape undoes wpa_supplicant's printf_encode of names (\xNN, \\, \",
// \e, \n, \r, \t) in STATUS, LIST_NETWORKS and SCAN_RESULTS.
func unescape(s string) string {
	if !strings.Contains(s, `\`) {
		return s
	}
	var b bytes.Buffer
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+1 < len(s) {
			switch s[i+1] {
			case 'x':
				if i+3 < len(s) {
					if v, err := strconv.ParseUint(s[i+2:i+4], 16, 8); err == nil {
						b.WriteByte(byte(v))
						i += 3
						continue
					}
				}
			case '\\', '"':
				b.WriteByte(s[i+1])
				i++
				continue
			case 'e', 'n', 'r', 't':
				b.WriteByte(map[byte]byte{'e': 033, 'n': '\n', 'r': '\r', 't': '\t'}[s[i+1]])
				i++
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String()
}
