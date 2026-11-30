package app

import (
	"context"
	"log"
	"omilos-backend/internal/database"
	"path/filepath"
	"testing"
	"time"

	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"
)

type TestManagerConfig struct {
	TestContainer   *postgres.PostgresContainer
	TestDB          database.Service
	SnapshotContext context.Context
}

var TestManager TestManagerConfig

const (
	dbName   = "test-db"
	dbPwd    = "test-password"
	dbUser   = "test-user"
	dbSchema = "test"
)

func mustStartPostgresContainer() (func(context.Context, ...testcontainers.TerminateOption) error, error) {
	initScripts := append(
		database.GetSqlFiles(filepath.Join("..", "..", "sql", "init")),
		database.GetSqlFiles(filepath.Join("..", "..", "sql", "testdata"))...,
	)

	dbContainer, err := postgres.Run(
		context.Background(),
		"postgres:18.6-alpine",
		postgres.WithOrderedInitScripts(initScripts...),
		postgres.WithDatabase(dbName),
		postgres.WithUsername(dbUser),
		postgres.WithPassword(dbPwd),
		// Snapshot/Restore open their own sql.DB. Use the pgx driver the app
		// already registers; the module defaults to lib/pq's "postgres".
		postgres.WithSQLDriver("pgx"),
		testcontainers.WithWaitStrategy(
			wait.ForLog("database system is ready to accept connections").
				WithOccurrence(2).
				WithStartupTimeout(2*time.Minute)),
	)
	if err != nil {
		log.Fatal(err)
	}

	dbHost, err := dbContainer.Host(context.Background())
	if err != nil {
		return dbContainer.Terminate, err
	}

	dbPort, err := dbContainer.MappedPort(context.Background(), "5432/tcp")
	if err != nil {
		return dbContainer.Terminate, err
	}

	db := database.NewCustom(dbUser, dbPwd, dbHost, dbPort.Port(), dbName)

	snapshotContext := context.Background()
	snapshotErr := dbContainer.Snapshot(snapshotContext)
	if snapshotErr != nil {
		return dbContainer.Terminate, snapshotErr
	}

	TestManager = TestManagerConfig{
		TestContainer:   dbContainer,
		TestDB:          db,
		SnapshotContext: snapshotContext,
	}

	return dbContainer.Terminate, err
}

// restoreDBAfterTest registers a cleanup that resets the database to the
// initial snapshot once the test (including its subtests) finishes.
//
// Restore drops and recreates the database, which makes Postgres terminate
// every open connection (SQLSTATE 57P01). The sql.DB pool would otherwise
// hand those dead idle connections to the next test, so we flush them.
func restoreDBAfterTest(t *testing.T) {
	t.Helper()
	t.Cleanup(func() {
		if err := TestManager.TestContainer.Restore(TestManager.SnapshotContext); err != nil {
			t.Fatalf("failed to restore db snapshot: %v", err)
		}

		conn := TestManager.TestDB.Conn()
		conn.SetMaxIdleConns(0) // closes all idle (now dead) connections
		conn.SetMaxIdleConns(2) // back to database/sql's default
	})
}

func TestMain(m *testing.M) {
	teardown, err := mustStartPostgresContainer()
	if err != nil {
		log.Fatalf("could not start postgres container: %v", err)
	}
	m.Run()

	if teardown != nil && teardown(context.Background()) != nil {
		log.Fatalf("could not teardown postgres container: %v", err)
	}
}
