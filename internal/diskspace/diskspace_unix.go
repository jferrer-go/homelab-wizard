//go:build darwin || linux

package diskspace

import (
	"fmt"
	"io/fs"
	"os"
	"syscall"
)

func usage(path string) (free, total uint64, err error) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return 0, 0, err
	}
	// Bavail: what an ordinary user may still write (root keeps a reserve).
	return uint64(st.Bavail) * uint64(st.Bsize), uint64(st.Blocks) * uint64(st.Bsize), nil // #nosec G115 -- block counts and sizes are never negative
}

// volumeID is the device the folder is on.
func volumeID(path string) string {
	if fi, err := os.Stat(path); err == nil {
		if st, ok := fi.Sys().(*syscall.Stat_t); ok {
			return fmt.Sprint(st.Dev)
		}
	}
	return path
}

// OnDisk is what a file takes on the disk, not how long it says it is: a
// sparse file (a streaming cache) can claim hundreds of gigabytes and hold
// few. link names a file with more than one name, "" for any other.
func OnDisk(info fs.FileInfo) (bytes int64, link string) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return info.Size(), ""
	}
	if st.Nlink > 1 {
		link = fmt.Sprint(st.Dev, "/", st.Ino)
	}
	return st.Blocks * 512, link
}
