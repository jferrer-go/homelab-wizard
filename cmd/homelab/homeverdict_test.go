package main

import "testing"

// Home's headline is opt-in, and anything that isn't yes or no is the default.
func TestHomeVerdict(t *testing.T) {
	for value, want := range map[string]bool{"": verdictDefault, "maybe": verdictDefault, "yes": true, " True ": true, "no": false, "FALSE": false} {
		if got := homeVerdict(map[string]string{"HOME_VERDICT": value}); got != want {
			t.Errorf("HOME_VERDICT=%q: %v, want %v", value, got, want)
		}
	}
}
