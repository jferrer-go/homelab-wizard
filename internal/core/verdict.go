package core

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/battery"
	"github.com/Snooper42/homelab-wizard/internal/diskspace"
	"github.com/Snooper42/homelab-wizard/internal/health"
	"github.com/Snooper42/homelab-wizard/internal/host"
	"github.com/Snooper42/homelab-wizard/internal/verdict"
)

// errDuplicatiStopped is Duplicati installed but not running: its jobs can't
// be asked about.
var errDuplicatiStopped = errors.New("Duplicati is stopped")

// Verdict is the homelab's verdict and the checks behind it, read fresh: it
// changes nothing. What can't be read becomes a note, never a pass.
func Verdict(ctx context.Context, root string) (verdict.Health, error) {
	c, err := Catalog(root)
	if err != nil {
		return verdict.Health{}, err
	}
	p, env, now := host.Current(), Env(root), time.Now()
	home, _ := os.UserHomeDir()
	tz := env["TZ"]
	if loc, err := time.LoadLocation(tz); tz != "" && err == nil {
		now = now.In(loc)
	} else if tz == "" {
		tz, _ = now.Zone()
	}
	name, _ := os.Hostname()
	in := verdict.In{Now: now, Machine: verdict.Machine{Name: strings.TrimSuffix(name, ".local"), Word: p.Machine},
		Runtime: p.Runtime, StartRuntime: p.StartRuntime, CanStart: p.RuntimeApp != "",
		Names: map[string]string{}, Covered: c.Covered, TimeZone: tz,
		Watchdog: health.LoadState(health.StatePath(root)),
		Disks:    diskspace.Check(diskspace.Locations(root, home, env))}
	for _, a := range c.Apps {
		in.Names[a.ID] = a.Name()
	}
	if _, _, err := Containers(ctx); err == nil {
		in.RuntimeUp = true
		if in.Status, err = Status(ctx, root); err != nil {
			return verdict.Health{}, err
		}
	}
	if in.Backups, err = Backups(ctx, root); err != nil {
		return verdict.Health{}, err
	}
	for _, a := range in.Status.Apps {
		if a.ID != "duplicati" {
			continue
		}
		if in.DuplicatiUp = a.State == "running"; !in.DuplicatiUp {
			in.JobsErr = errDuplicatiStopped
		}
	}
	if in.DuplicatiUp {
		if in.Jobs, in.JobsErr = DuplicatiJobs(ctx, root); in.JobsErr == nil {
			in.Gaps, in.JobsErr = BackupGaps(ctx, root)
		}
	}
	if !in.RuntimeUp {
		in.JobsErr = errDuplicatiStopped
	}
	in.BackupsLeave = leaves(place(root, home, env["BACKUP_DESTINATION"]))
	in.PhotosEmpty = emptyFolder(place(root, home, env["IMMICH_UPLOAD_LOCATION"]))
	in.OnBattery, in.HasBattery = battery.Power()
	if in.Drive = diskspace.ExternalDrive(place(root, home, env["MEDIA_ROOT"])); in.Drive != "" {
		in.DriveMounted = diskspace.Mounted(in.Drive)
	}
	return verdict.Judge(in), nil
}

// place resolves a folder setting as the compose files do; "" stays "".
func place(root, home, p string) string {
	switch {
	case p == "":
		return ""
	case strings.HasPrefix(p, "~/"):
		return filepath.Join(home, p[2:])
	case !filepath.IsAbs(p):
		return filepath.Join(root, p)
	}
	return p
}

// leaves is whether what is written to folder leaves this machine's own
// disk: it is on an external drive, or in a folder that syncs to a cloud.
func leaves(folder string) bool {
	if folder == "" {
		return false
	}
	for _, s := range []string{"/Library/CloudStorage/", "/Library/Mobile Documents/", "/OneDrive", "/Dropbox", "/Google Drive"} {
		if strings.Contains(filepath.ToSlash(folder)+"/", s) {
			return true
		}
	}
	return diskspace.ExternalDrive(folder) != ""
}

// emptyFolder is whether folder is missing or holds nothing.
func emptyFolder(folder string) bool {
	entries, err := os.ReadDir(folder)
	return err != nil || len(entries) == 0
}
