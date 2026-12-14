// Run via go test -overlay against the SealChat service package, never a live world.
package service

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestStoryWeavePackage(t *testing.T) {
	root := os.Getenv("STORY_ROOT")
	if !filepath.IsAbs(root) {
		t.Fatal("STORY_ROOT must point to the app")
	}
	const name = "sealchat.story-weave.demo-0.1.0"
	pack := filepath.Join(root, "dist", "pack", name+".zip")
	for _, upgrade := range []bool{false, true} {
		mode := "install"
		if upgrade {
			mode = "upgrade"
		}
		t.Run(mode, func(t *testing.T) {
			channelAppFixture(t)
			startTestChannelAppRuntimes(t)
			ctx := t.Context()
			source := pack
			if upgrade {
				var entries []embedZipEntry
				dir := filepath.Join(root, name)
				err := filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
					if err != nil || d.IsDir() {
						return err
					}
					rel, err := filepath.Rel(dir, path)
					if err != nil {
						return err
					}
					data, err := os.ReadFile(path)
					entries = append(entries, embedZipEntry{Name: filepath.ToSlash(rel), Body: data})
					return err
				})
				if err != nil {
					t.Fatal(err)
				}
				source = writeEmbedZip(t, entries)
			}
			app, err := ImportWorldChannelApp(ctx, "O", "W", ChannelAppImportSource{ZipPath: source})
			if err != nil {
				t.Fatal(err)
			}
			if app.Enabled || len(app.ApprovedCapabilities) != 0 {
				t.Fatal("unexpected auto-approval")
			}
			enabled := true
			caps := []string{"context.read", "events.subscribe", "backend.call", "permissions.read", "storage.read", "storage.write", "events.publish"}
			if _, err = PatchWorldChannelApp("O", "W", app.ID, WorldChannelAppPatch{Enabled: &enabled, ApprovedCapabilities: &caps}); err != nil {
				t.Fatal(err)
			}
			instance, err := CreateChannelAppInstance("O", "W", app.ID, ChannelAppInstanceRequest{Scope: "channel", ChannelID: "C1"})
			if err != nil {
				t.Fatal(err)
			}
			call := func(user, method, input string) map[string]int {
				t.Helper()
				raw, err := InvokeChannelApp(ctx, foregroundCall(instance.ID, user, "C1", method, input))
				if err != nil {
					t.Fatal(err)
				}
				var view struct {
					Nodes []struct {
						ID    string
						Value int
					}
				}
				if err := json.Unmarshal(raw, &view); err != nil {
					t.Fatal(err)
				}
				nodes := map[string]int{}
				for _, n := range view.Nodes {
					nodes[n.ID] = n.Value
				}
				return nodes
			}
			if upgrade {
				call("O", "board.command", `{"requestId":"old","command":{"type":"adjust","nodeId":"ritual","delta":1}}`)
				updated, err := UpdateWorldChannelAppSource(ctx, "O", "W", app.ID, ChannelAppImportSource{ZipPath: pack})
				if err != nil || updated.PackageHash == app.PackageHash || len(updated.MissingCapabilities) != 0 {
					t.Fatalf("update: %v, %v", updated, err)
				}
				if call("O", "board.get", `{}`)["ritual"] != 5 {
					t.Fatal("lost existing progress")
				}
				if call("O", "board.command", `{"requestId":"undo","expectedVersion":1,"command":{"type":"undo"}}`)["ritual"] != 4 {
					t.Fatal("lost old undo history")
				}
			} else {
				if len(call("O", "board.get", `{}`)) != 0 {
					t.Fatal("new instance should be empty")
				}
				call("O", "board.command", `{"requestId":"seed","expectedVersion":0,"command":{"type":"reset"}}`)
			}
			if _, visible := call("M2", "board.get", `{}`)["sealed"]; visible {
				t.Fatal("secret visible to spectator")
			}
			for _, method := range []string{"board.announce", "board.syncClock"} {
				if _, err := InvokeChannelApp(ctx, foregroundCall(instance.ID, "O", "C1", method, `{}`)); channelAppCode(err) != "PERMISSION_DENIED" {
					t.Fatalf("%s: %v", method, err)
				}
			}
		})
	}
}
