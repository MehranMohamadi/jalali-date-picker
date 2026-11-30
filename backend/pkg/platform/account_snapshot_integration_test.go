package platform

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAccountSnapshotIsolationAndDeletion(t *testing.T) {
	url := os.Getenv("BUDGETYAR_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("BUDGETYAR_TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	store := &Store{pool: pool}
	const passphrase = "disposable-backend-test"
	suffix, err := newRandomHex(5)
	if err != nil {
		t.Fatal(err)
	}
	register := func(label string) (Account, string) {
		t.Helper()
		account, session, _, err := store.RegisterAccount(ctx, "beta_"+suffix+label, passphrase, label, false)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			cleanupCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
			defer stop()
			if _, err := pool.Exec(cleanupCtx, `DELETE FROM budgetyar_users WHERE id = $1`, account.ID); err != nil {
				t.Errorf("cleanup account: %v", err)
			}
		})
		return account, session
	}

	first, session := register("first")
	second, otherSession := register("second")
	documents := []json.RawMessage{json.RawMessage(`{"test":1}`), json.RawMessage(`{"test":2}`)}
	type saveResult struct {
		index    int
		snapshot Snapshot
		err      error
	}
	results := make(chan saveResult, len(documents))
	for index, document := range documents {
		go func() {
			snapshot, err := store.SaveSnapshot(ctx, first.ID, 0, document)
			results <- saveResult{index, snapshot, err}
		}()
	}

	winner := -1
	conflicts := 0
	for range documents {
		result := <-results
		if errors.Is(result.err, ErrVersionConflict) {
			conflicts++
			continue
		}
		if result.err != nil || result.snapshot.Version != 1 || winner != -1 {
			t.Fatalf("concurrent first write returned %+v", result)
		}
		winner = result.index
	}
	if winner < 0 || conflicts != 1 {
		t.Fatalf("want exactly one winner and one conflict, got winner=%d conflicts=%d", winner, conflicts)
	}
	stored, err := store.LoadSnapshot(ctx, first.ID)
	var decoded struct{ Test int }
	if err != nil || json.Unmarshal(stored.Data, &decoded) != nil || decoded.Test != winner+1 || stored.Version != 1 {
		t.Fatalf("winner's snapshot was overwritten: %+v, %v", stored, err)
	}

	if _, err := store.LoadSnapshot(ctx, second.ID); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("second account unexpectedly has a snapshot: %v", err)
	}
	if _, err := store.SaveSnapshot(ctx, second.ID, 0, json.RawMessage(`{"test":3}`)); err != nil {
		t.Fatal(err)
	}
	_, token, err := store.CreateMCPToken(ctx, first.ID, "test token", false, 1)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.DeleteAccount(ctx, first.ID, "wrong"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("wrong password deleted account: %v", err)
	}
	if err := store.DeleteAccount(ctx, first.ID, passphrase); err != nil {
		t.Fatal(err)
	}
	if _, err := store.AccountForSession(ctx, session); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("deleted account session still works: %v", err)
	}
	if _, _, err := store.AccountForMCPToken(ctx, token); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("deleted account key still works: %v", err)
	}
	if _, err := store.LoadSnapshot(ctx, first.ID); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("deleted account still has a snapshot: %v", err)
	}
	if _, err := store.AccountForSession(ctx, otherSession); err != nil {
		t.Fatalf("other account's session changed: %v", err)
	}
	if sibling, err := store.LoadSnapshot(ctx, second.ID); err != nil || sibling.Version != 1 {
		t.Fatalf("other account's snapshot changed: %+v, %v", sibling, err)
	}
}
