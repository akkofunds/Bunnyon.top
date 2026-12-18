//go:build windows && (amd64 || arm64)

package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

//go:embed assets/*
var embedded embed.FS

const upstream = "https://bunnyontop.vercel.app"
const lease = 3 * time.Second

var user32 = syscall.NewLazyDLL("user32.dll")
var sendInput = user32.NewProc("SendInput")
var cursor = user32.NewProc("SetCursorPos")
var metrics = user32.NewProc("GetSystemMetrics")
var pause = user32.NewProc("GetAsyncKeyState")
var dpi = user32.NewProc("SetProcessDPIAware")

type rawInput struct {
	Kind uint32
	Pad  uint32
	Data [32]byte
}
type event struct {
	Kind   string  `json:"kind"`
	Code   string  `json:"code"`
	Down   bool    `json:"down"`
	Button int     `json:"button"`
	Steps  int     `json:"steps"`
	DX     int     `json:"dx"`
	DY     int     `json:"dy"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
}
type session struct {
	mu      sync.Mutex
	enabled bool
	until   time.Time
	keys    map[string]bool
	buttons map[int]bool
}

func submit(v rawInput) bool {
	n, _, _ := sendInput.Call(1, uintptr(unsafe.Pointer(&v)), unsafe.Sizeof(v))
	return n == 1
}
func vk(code string) (uint16, bool) {
	if len(code) == 4 && strings.HasPrefix(code, "Key") && code[3] >= 'A' && code[3] <= 'Z' {
		return uint16(code[3]), true
	}
	if len(code) == 6 && strings.HasPrefix(code, "Digit") && code[5] >= '0' && code[5] <= '9' {
		return uint16(code[5]), true
	}
	v, ok := keys[code]
	return v, ok
}

var keys = map[string]uint16{
	"Backspace": 8, "Tab": 9, "Enter": 13, "Escape": 27, "Space": 32,
	"PageUp": 33, "PageDown": 34, "End": 35, "Home": 36, "ArrowLeft": 37, "ArrowUp": 38, "ArrowRight": 39, "ArrowDown": 40,
	"Delete": 46, "ShiftLeft": 160, "ShiftRight": 161, "ControlLeft": 162, "ControlRight": 163,
	"F1": 112, "F2": 113, "F3": 114, "F4": 115, "F5": 116, "F6": 117, "F7": 118, "F8": 119, "F9": 120, "F10": 121, "F11": 122, "F12": 123,
	"AltLeft": 164, "AltRight": 165, "Insert": 45, "CapsLock": 20,
	"Numpad0": 96, "Numpad1": 97, "Numpad2": 98, "Numpad3": 99, "Numpad4": 100, "Numpad5": 101, "Numpad6": 102, "Numpad7": 103, "Numpad8": 104, "Numpad9": 105,
	"NumpadAdd": 107, "NumpadSubtract": 109, "NumpadMultiply": 106, "NumpadDivide": 111, "NumpadDecimal": 110, "NumpadEnter": 13,
	"Semicolon": 186, "Equal": 187, "Comma": 188, "Minus": 189, "Period": 190, "Slash": 191, "Backquote": 192, "BracketLeft": 219, "Backslash": 220, "BracketRight": 221, "Quote": 222,
}

func keyboard(code string, down bool) bool {
	v, ok := vk(code)
	if !ok {
		return false
	}
	i := rawInput{Kind: 1}
	binary.LittleEndian.PutUint16(i.Data[0:], v)
	var flags uint32
	if (v >= 33 && v <= 40) || v == 45 || v == 46 || v == 111 || v == 163 || v == 165 || code == "NumpadEnter" {
		flags |= 1
	}
	if !down {
		flags |= 2
	}
	binary.LittleEndian.PutUint32(i.Data[4:], flags)
	return submit(i)
}
func mouseButton(button int, down bool) bool {
	if button < 0 || button > 2 {
		return false
	}
	flags := []uint32{2, 32, 8}[button]
	if !down {
		flags *= 2
	}
	i := rawInput{}
	binary.LittleEndian.PutUint32(i.Data[12:], flags)
	return submit(i)
}
func singleMonitor() bool { v, _, _ := metrics.Call(80); return v == 1 }
func (s *session) release() {
	for code := range s.keys {
		keyboard(code, false)
		delete(s.keys, code)
	}
	for button := range s.buttons {
		mouseButton(button, false)
		delete(s.buttons, button)
	}
}
func (s *session) stop() { s.enabled = false; s.release() }
func (s *session) apply(e event) bool {
	switch e.Kind {
	case "move":
		if math.IsNaN(e.X) || math.IsNaN(e.Y) || e.X < 0 || e.X > 1 || e.Y < 0 || e.Y > 1 {
			return false
		}
		w, _, _ := metrics.Call(0)
		h, _, _ := metrics.Call(1)
		if w < 2 || h < 2 {
			return false
		}
		ok, _, _ := cursor.Call(uintptr(math.Round(e.X*float64(w-1))), uintptr(math.Round(e.Y*float64(h-1))))
		return ok != 0
	case "relative":
		if e.DX < -768 || e.DX > 768 || e.DY < -768 || e.DY > 768 {
			return false
		}
		if e.DX == 0 && e.DY == 0 {
			return true
		}
		i := rawInput{}
		binary.LittleEndian.PutUint32(i.Data[0:], uint32(int32(e.DX)))
		binary.LittleEndian.PutUint32(i.Data[4:], uint32(int32(e.DY)))
		binary.LittleEndian.PutUint32(i.Data[12:], 0x2001) // MOUSEEVENTF_MOVE | MOUSEEVENTF_MOVE_NOCOALESCE
		return submit(i)
	case "key":
		if _, ok := vk(e.Code); !ok {
			return false
		}
		if e.Down {
			if s.keys[e.Code] {
				return true
			}
			if !keyboard(e.Code, true) {
				return false
			}
			s.keys[e.Code] = true
		} else if s.keys[e.Code] {
			if !keyboard(e.Code, false) {
				return false
			}
			delete(s.keys, e.Code)
		}
		return true
	case "button":
		if e.Button < 0 || e.Button > 2 {
			return false
		}
		if e.Down {
			if s.buttons[e.Button] {
				return true
			}
			if !mouseButton(e.Button, true) {
				return false
			}
			s.buttons[e.Button] = true
		} else if s.buttons[e.Button] {
			if !mouseButton(e.Button, false) {
				return false
			}
			delete(s.buttons, e.Button)
		}
		return true
	case "wheel":
		if e.Steps == 0 || e.Steps < -3 || e.Steps > 3 {
			return false
		}
		i := rawInput{}
		binary.LittleEndian.PutUint32(i.Data[8:], uint32(int32(e.Steps*120)))
		binary.LittleEndian.PutUint32(i.Data[12:], 0x0800) // MOUSEEVENTF_WHEEL
		return submit(i)
	case "release":
		s.release()
		return true
	}
	return false
}
func main() {
	dpi.Call()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	var random [24]byte
	if _, err = rand.Read(random[:]); err != nil {
		log.Fatal(err)
	}
	secret := hex.EncodeToString(random[:])
	origin := "http://" + ln.Addr().String()
	s := &session{keys: map[string]bool{}, buttons: map[int]bool{}}
	go func() {
		for now := range time.NewTicker(150 * time.Millisecond).C {
			s.mu.Lock()
			pressed, _, _ := pause.Call(0x13) // Pause / Break forces a local stop.
			if s.enabled && (now.After(s.until) || pressed&0x8000 != 0 || !singleMonitor()) {
				s.stop()
			}
			s.mu.Unlock()
		}
	}()
	assets, _ := fs.Sub(embedded, "assets")
	static := http.FileServer(http.FS(assets))
	client := &http.Client{Timeout: 9 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		if r.Host != ln.Addr().String() {
			http.Error(w, "Invalid host", 403)
			return
		}
		if r.Method == "GET" {
			if r.URL.Path == "/local/settings" {
				if r.Header.Get("Sec-Fetch-Site") != "same-origin" {
					http.Error(w, "Open the Windows helper page", 403)
					return
				}
				w.Header().Set("Content-Type", "application/json")
				json.NewEncoder(w).Encode(map[string]any{"token": secret, "singleMonitor": singleMonitor(), "wheel": true, "extraKeys": true, "relativeMouse": true})
				return
			}
			switch r.URL.Path {
			case "/", "/stream-test.js", "/stream-test.css", "/controls.js":
				static.ServeHTTP(w, r)
			default:
				http.NotFound(w, r)
			}
			return
		}
		if r.Method != "POST" || r.Header.Get("Origin") != origin ||
			subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Bunny-Local")), []byte(secret)) != 1 ||
			!strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			http.Error(w, "Forbidden", 403)
			return
		}
		if r.URL.Path == "/api/pair" {
			body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 30000))
			if err != nil {
				http.Error(w, "Invalid request", 400)
				return
			}
			var info struct {
				Action string `json:"action"`
			}
			if json.Unmarshal(body, &info) != nil {
				http.Error(w, "Invalid request", 400)
				return
			}
			switch info.Action {
			case "create", "hostState", "approve", "close":
			default:
				http.Error(w, "Host actions only", 403)
				return
			}
			next, _ := http.NewRequestWithContext(r.Context(), "POST", upstream+"/api/pair", bytes.NewReader(body))
			next.Header.Set("Origin", upstream)
			next.Header.Set("Content-Type", "application/json")
			result, err := client.Do(next)
			if err != nil {
				http.Error(w, "Can't reach Bunnyon.top", 503)
				return
			}
			defer result.Body.Close()
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(result.StatusCode)
			io.Copy(w, io.LimitReader(result.Body, 32000))
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.enabled && time.Now().After(s.until) {
			s.stop()
		}
		switch r.URL.Path {
		case "/local/enable":
			if !singleMonitor() {
				http.Error(w, "Use one active monitor to enable control", 409)
				return
			}
			s.release()
			s.enabled = true
			s.until = time.Now().Add(lease)
			w.WriteHeader(204)
		case "/local/stop":
			s.stop()
			w.WriteHeader(204)
		case "/local/input":
			if !s.enabled || !singleMonitor() {
				s.stop()
				http.Error(w, "Control is off", 409)
				return
			}
			var events []event
			if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&events) != nil || len(events) > 24 {
				http.Error(w, "Invalid input", 400)
				return
			}
			for _, e := range events {
				if !s.apply(e) {
					s.stop()
					http.Error(w, "Input stopped", 409)
					return
				}
			}
			s.until = time.Now().Add(lease)
			w.WriteHeader(204)
		default:
			http.NotFound(w, r)
		}
	})
	fmt.Println("Bunny Windows helper (video stays in your browser)")
	fmt.Println("Open on this PC:", origin)
	fmt.Println("Leave this window open. Press Pause/Break or close the window to stop.")
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 12 * time.Second, IdleTimeout: 8 * time.Second, MaxHeaderBytes: 8192}
	interrupts := make(chan os.Signal, 1)
	signal.Notify(interrupts, os.Interrupt)
	go func() {
		<-interrupts
		s.mu.Lock()
		s.stop()
		s.mu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		server.Shutdown(ctx)
	}()
	if err := server.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
