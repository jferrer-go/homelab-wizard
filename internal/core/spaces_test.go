package core

import (
	"path/filepath"
	"testing"

	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/outside"
)

func TestSpacePlaces(t *testing.T) {
	root, home := filepath.Join(t.TempDir(), "homelab"), t.TempDir()
	stack := filepath.Join(home, "plex")
	in := func(project, dir string) docker.Container {
		return docker.Container{Labels: map[string]string{"com.docker.compose.project": project, "com.docker.compose.project.working_dir": dir}}
	}
	stacks := []outside.Stack{{Name: "Rusty", Project: "rusty", Mounts: []outside.Mount{{Name: "Cloud", Path: "/mnt/cloud"}}}, {Name: "Home", Project: "atop"}}
	places := spacePlaces(root, home, map[string]string{"MEDIA_ROOT": "~/Media", "IMMICH_UPLOAD_LOCATION": "~/Media/photos", "BACKUP_DESTINATION": "./backups"}, stacks,
		[]docker.Container{in("homelab_media", "/x"), in("rusty", stack), in("rusty", stack), in("atop", home)})
	got := map[string]int{}
	paths := map[string]string{}
	for _, p := range places {
		got[p.ID]++
		paths[p.ID] = p.Path
	}
	if got["photos"] != 2 || got["outside:rusty"] != 1 || got["outside:atop"] != 0 || got["media"] != 1 || paths["outside:rusty"] != stack ||
		paths["backups"] != filepath.Join(root, "backups") || paths["photo-thumbs"] != filepath.Join(home, "Media", "photos", "thumbs") {
		t.Errorf("%+v", places)
	}
	if m := outsideMounts(stacks); len(m) != 1 || m[0] != "/mnt/cloud" {
		t.Errorf("%v", m)
	}
	if s := dockerSpaces([]docker.Usage{{Type: "Images", Size: "37.01GB"}, {Type: "Build Cache", Size: "0B"}, {Type: "Odd", Size: "1GB"}}); len(s) != 1 || s[0].Bytes != 37010000000 {
		t.Errorf("%+v", s)
	}
}
