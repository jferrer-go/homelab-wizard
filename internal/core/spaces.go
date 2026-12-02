package core

import (
	"context"
	"os"
	"path/filepath"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/appdata"
	"github.com/Snooper42/homelab-wizard/internal/diskspace"
	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/outside"
	"github.com/Snooper42/homelab-wizard/internal/storage"
)

// spacesTime is the longest measuring may take: a library of millions of
// files on a slow drive must not hold up the rest of the night.
const spacesTime = 20 * time.Minute

// Spaces measures where the disk's room goes: the photos, what Immich makes
// of them, the other folders in .env, the apps' data, the stacks run outside
// the homelab, and Docker's own. It only reads.
func Spaces(ctx context.Context, root string, client *docker.Client, containers []docker.Container) []storage.Space {
	ctx, cancel := context.WithTimeout(ctx, spacesTime)
	defer cancel()
	home, _ := os.UserHomeDir()
	stacks, _ := outside.Load(root)
	list := storage.Measure(ctx, spacePlaces(root, home, Env(root), stacks, containers), outsideMounts(stacks))
	if client != nil {
		if use, err := client.DiskUsage(ctx); err == nil {
			list = append(list, dockerSpaces(use)...)
		}
	}
	storage.SortSpaces(list)
	return list
}

func spacePlaces(root, home string, env map[string]string, stacks []outside.Stack, containers []docker.Container) []storage.Place {
	places := []storage.Place{}
	names := map[string]string{"media": "Other media", "downloads": "Downloads", "backups": "Backups", "Jellyfin data": "Jellyfin data", "Syncthing": "Syncthing"}
	for _, l := range diskspace.Locations(root, home, env) {
		if l.Name == "photos" {
			for _, p := range []storage.Place{
				{ID: "photos", Name: "Photos (Immich)", Path: "library"}, {ID: "photos", Name: "Photos (Immich)", Path: "upload"},
				{ID: "photo-videos", Name: "Converted videos", Path: "encoded-video"}, {ID: "photo-thumbs", Name: "Photo thumbnails", Path: "thumbs"},
				{ID: "photo-backups", Name: "Immich database", Path: "backups"},
			} {
				p.Path = filepath.Join(l.Path, p.Path)
				places = append(places, p)
			}
		} else if name := names[l.Name]; name != "" {
			places = append(places, storage.Place{ID: l.Name, Name: name, Path: l.Path})
		}
	}
	places = append(places, storage.Place{ID: "appdata", Name: "App data", Path: appdata.Dir(root)}, storage.Place{ID: "appdata", Name: "App data", Path: filepath.Join(root, "appdata")})
	for _, s := range stacks {
		for _, c := range containers {
			// A stack started from the home folder itself isn't all of it.
			if dir := c.Labels["com.docker.compose.project.working_dir"]; c.Project() == s.Project && filepath.IsAbs(dir) && filepath.Clean(dir) != filepath.Clean(home) && filepath.Dir(dir) != dir {
				places = append(places, storage.Place{ID: "outside:" + s.Project, Name: s.Name + " (its folder)", Path: dir})
				break
			}
		}
	}
	return places
}

// outsideMounts are the outside stacks' mounts, a cloud drive's as a rule:
// never measured, never touched.
func outsideMounts(stacks []outside.Stack) []string {
	var out []string
	for _, s := range stacks {
		for _, m := range s.Mounts {
			out = append(out, m.Path)
		}
	}
	return out
}

func dockerSpaces(use []docker.Usage) []storage.Space {
	names := map[string][2]string{"Images": {"docker-images", "Docker images"}, "Containers": {"docker-containers", "Docker containers"}, "Local Volumes": {"docker-volumes", "Docker volumes"}, "Build Cache": {"docker-cache", "Docker build cache"}}
	var out []storage.Space
	for _, u := range use {
		if n, ok := names[u.Type]; ok && storage.DockerSize(u.Size) > 0 {
			out = append(out, storage.Space{ID: n[0], Name: n[1], Bytes: storage.DockerSize(u.Size)})
		}
	}
	return out
}

// RecordSpaces puts the spaces in rec, with what each grew since the nights
// kept in the reading before it.
func RecordSpaces(root string, rec *storage.Record, spaces []storage.Space) {
	rec.Spaces, rec.Nights = storage.Grown(spaces, storage.Load(storage.Path(root)).Nights, rec.When)
}
