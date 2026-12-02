//go:build !darwin && !linux && !windows

package diskspace

import (
	"errors"
	"io/fs"
)

func usage(string) (uint64, uint64, error) { return 0, 0, errors.New("not supported on this system") }

func volumeID(path string) string { return path }

// OnDisk is the file's size: what it takes on the disk isn't asked here.
func OnDisk(info fs.FileInfo) (bytes int64, link string) { return info.Size(), "" }
