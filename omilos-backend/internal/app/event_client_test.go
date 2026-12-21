package app

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEventsGetEventsForAcceptedUser(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	numExpectedEvents := 2
	events, err := eventClient.GetEventsForUser(1)
	assert.Equal(t, err, nil)
	assert.Equal(t, numExpectedEvents, len(events), "Expected to get %d event for user 1. Got %d\n", numExpectedEvents, len(events))
}

func TestEventsGetEventsForPendingUser(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	numExpectedEvents := 0
	events, err := eventClient.GetEventsForUser(3)
	assert.Equal(t, err, nil)
	assert.Equal(t, numExpectedEvents, len(events), "Expected to get %d event for user 3. Got %d\n", numExpectedEvents, len(events))
}

func TestEventsGetMembers(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	// Users as seeded in sql/testdata/init-db.sql
	aragorn := User{Id: 1, ClerkId: "clerk_id_1", UserName: "test-aragorn", FirstName: "Aragorn", LastName: "Strider", Email: "astrider@gmail.com", ImageUrl: "placeholder"}
	sam := User{Id: 2, ClerkId: "clerk_id_2", UserName: "test-sam", FirstName: "Sam", LastName: "Gamgee", Email: "samgee@gmail.com", ImageUrl: "placeholder"}
	frodo := User{Id: 3, ClerkId: "clerk_id_3", UserName: "test-frodo", FirstName: "Frodo", LastName: "Baggins", Email: "frodobaggins@gmail.com", ImageUrl: "placeholder"}
	gandalf := User{Id: 4, ClerkId: "clerk_id_4", UserName: "test-gandalf", FirstName: "Gandalf", LastName: "The White", Email: "gandalf@gmail.com", ImageUrl: "placeholder"}

	tests := []struct {
		name     string
		eventId  int64
		expected []EventMember
	}{
		{
			name:    "Event 1 members",
			eventId: 1,
			expected: []EventMember{
				{User: aragorn, RSVPStatus: RSVPStatusAccepted, MemberRole: MemberRoleHost},
				{User: sam, RSVPStatus: RSVPStatusAccepted, MemberRole: MemberRoleViewer},
				{User: frodo, RSVPStatus: RSVPStatusPending, MemberRole: MemberRoleViewer},
				{User: gandalf, RSVPStatus: RSVPStatusAccepted, MemberRole: MemberRoleViewer},
			},
		},
		{
			name:    "Event 2 members",
			eventId: 2,
			expected: []EventMember{
				{User: aragorn, RSVPStatus: RSVPStatusAccepted, MemberRole: MemberRoleEditor},
				{User: sam, RSVPStatus: RSVPStatusAccepted, MemberRole: MemberRoleHost},
				{User: frodo, RSVPStatus: RSVPStatusPending, MemberRole: MemberRoleEditor},
				{User: gandalf, RSVPStatus: RSVPStatusAccepted, MemberRole: MemberRoleEditor},
			},
		},
		{
			name:     "Nonexistent event has no members",
			eventId:  999,
			expected: []EventMember{},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			members, err := eventClient.GetEventMembers(tt.eventId)
			assert.NoError(t, err)

			// Timestamps come from NOW() at seed time, so just check they're
			// populated, then clear them for the struct comparison.
			for i := range members {
				assert.NotEmpty(t, members[i].CreatedAt)
				assert.NotEmpty(t, members[i].StatusUpdatedAt)
				members[i].CreatedAt = ""
				members[i].StatusUpdatedAt = ""
			}

			// All rows for an event share created_at, so the query's
			// ORDER BY falls through to user id.
			assert.Equal(t, tt.expected, members)
		})
	}
}

func TestEventsUpdateEventDetails(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	now := time.Now().UTC()
	newDate := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).Format(time.RFC3339)

	update := Event{
		Title:       "New Event Title",
		Description: "New Description",
		Date:        newDate,
		ImageURL:    "New Image URL Placeholder",
	}

	_, updateEventErr := eventClient.UpdateEventDetails(context.Background(), 1, update)
	assert.NoError(t, updateEventErr)

	savedEvent, getEventDetailsErr := eventClient.GetEventDetails(1, 1)
	assert.NoError(t, getEventDetailsErr)

	assert.Equal(t, update.Title, savedEvent.Title)
	assert.Equal(t, update.Description, savedEvent.Description)
	assert.Equal(t, update.Date, savedEvent.Date)
	assert.Equal(t, update.ImageURL, savedEvent.ImageURL)

	// Fields not touched by the update should be preserved.
	assert.Equal(t, int64(1), savedEvent.Id)
	assert.Equal(t, "event-slug-1", savedEvent.Slug)
	assert.Equal(t, int64(1), savedEvent.HostId)
}

func TestEventsUpdateEventDetailsReturnsUnusedImage(t *testing.T) {
	restoreDBAfterTest(t)
	eventClient := NewEventClient(TestManager.TestDB, NewUserClient(TestManager.TestDB))
	ctx := context.Background()

	setImage := func(eventId int64, imageURL any) {
		t.Helper()
		_, err := TestManager.TestDB.Conn().Exec("UPDATE events SET image_url = $1 WHERE id = $2", imageURL, eventId)
		require.NoError(t, err)
	}
	save := func(imageURL string) string {
		t.Helper()
		unused, err := eventClient.UpdateEventDetails(ctx, 1, Event{Title: "Event 1", Date: "2027-01-01T00:00:00Z", ImageURL: imageURL})
		require.NoError(t, err)
		return unused
	}

	setImage(1, "https://example.test/old.jpg")
	assert.Equal(t, "https://example.test/old.jpg", save("https://example.test/new.jpg"), "replaced image")
	assert.Equal(t, "", save("https://example.test/new.jpg"), "same image saved again")
	assert.Equal(t, "https://example.test/new.jpg", save(""), "image removed")
	assert.Equal(t, "", save("https://example.test/first.jpg"), "no previous image")

	setImage(1, nil)
	assert.Equal(t, "", save("https://example.test/first.jpg"), "NULL previous image")

	// Event 2 still shows the old image, so it must not be deleted
	setImage(1, "https://example.test/shared.jpg")
	setImage(2, "https://example.test/shared.jpg")
	assert.Equal(t, "", save("https://example.test/new.jpg"), "image another event uses")

	_, err := eventClient.UpdateEventDetails(ctx, 9999, Event{Title: "Missing", Date: "2027-01-01T00:00:00Z"})
	assert.ErrorIs(t, err, ErrEventNotFound)
}

func TestEventsDeleteEventReturnsUnusedImage(t *testing.T) {
	restoreDBAfterTest(t)
	eventClient := NewEventClient(TestManager.TestDB, NewUserClient(TestManager.TestDB))
	ctx := context.Background()

	createEvent := func(imageURL string) int64 {
		t.Helper()
		var id int64
		err := TestManager.TestDB.Conn().Get(&id, `INSERT INTO events(host_id, slug, title, description, image_url, date)
			VALUES (1, $1, 'Party', '', NULLIF($2, ''), NOW()) RETURNING id`, fmt.Sprintf("delete-image-%d", time.Now().UnixNano()), imageURL)
		require.NoError(t, err)
		return id
	}

	unused, err := eventClient.DeleteEvent(ctx, createEvent("https://example.test/cover.jpg"), 1)
	require.NoError(t, err)
	assert.Equal(t, "https://example.test/cover.jpg", unused, "cover image of the deleted event")

	unused, err = eventClient.DeleteEvent(ctx, createEvent(""), 1)
	require.NoError(t, err)
	assert.Equal(t, "", unused, "event without a cover image")

	shared := createEvent("https://example.test/shared.jpg")
	keeper := createEvent("https://example.test/shared.jpg")
	unused, err = eventClient.DeleteEvent(ctx, shared, 1)
	require.NoError(t, err)
	assert.Equal(t, "", unused, "image another event still uses")

	// Only the host can delete, and a refused delete must not report an image
	unused, err = eventClient.DeleteEvent(ctx, keeper, 2)
	assert.ErrorIs(t, err, ErrEventNotFound)
	assert.Equal(t, "", unused)
	imageURL, err := eventClient.GetEventImageURL(ctx, keeper)
	require.NoError(t, err)
	assert.Equal(t, "https://example.test/shared.jpg", imageURL, "the other event keeps its image")
}

func TestEventsGetEventImageURL(t *testing.T) {
	restoreDBAfterTest(t)
	eventClient := NewEventClient(TestManager.TestDB, NewUserClient(TestManager.TestDB))

	// Events can have no image at all, which is stored as NULL or as an empty string
	for _, stored := range []any{"https://example.test/cover.jpg", "", nil} {
		if _, err := TestManager.TestDB.Conn().Exec("UPDATE events SET image_url = $1 WHERE id = 1", stored); err != nil {
			t.Fatalf("failed to set image_url: %v", err)
		}
		want, _ := stored.(string)

		got, err := eventClient.GetEventImageURL(context.Background(), 1)
		if err != nil || got != want {
			t.Errorf("stored %v: expected %q, got %q (err %v)", stored, want, got, err)
		}
	}

	if _, err := eventClient.GetEventImageURL(context.Background(), 9999); err == nil {
		t.Error("expected an error for an event that doesn't exist")
	}
}

func TestEventsGetMemberRole(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)
	t.Run("GET Role for Event 1 User 1", func(t *testing.T) {
		role, getMemberRoleErr := eventClient.GetEventMemberRole(1, 1)
		assert.NoError(t, getMemberRoleErr)
		assert.Equal(t, MemberRoleHost, role)
	})

	t.Run("GET Role for Event 1 User 2", func(t *testing.T) {
		role, getMemberRoleErr := eventClient.GetEventMemberRole(1, 2)
		assert.NoError(t, getMemberRoleErr)
		assert.Equal(t, MemberRoleViewer, role)
	})

	t.Run("GET Role for Event 1 User 3", func(t *testing.T) {
		role, getMemberRoleErr := eventClient.GetEventMemberRole(1, 3)
		assert.NoError(t, getMemberRoleErr)
		assert.Equal(t, MemberRoleViewer, role)
	})

	t.Run("GET Role for Event 1 User 4", func(t *testing.T) {
		role, getMemberRoleErr := eventClient.GetEventMemberRole(1, 4)
		assert.NoError(t, getMemberRoleErr)
		assert.Equal(t, MemberRoleViewer, role)
	})
}

func TestEventsUpdateMemberRole(t *testing.T) {
	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	// Roles as seeded in sql/testdata/init-db.sql, keyed by user id.
	seededRoles := map[int64]map[int64]MemberRole{
		1: {1: MemberRoleHost, 2: MemberRoleViewer, 3: MemberRoleViewer, 4: MemberRoleViewer},
		2: {1: MemberRoleEditor, 2: MemberRoleHost, 3: MemberRoleEditor, 4: MemberRoleEditor},
	}

	rolesFor := func(t *testing.T, eventId int64) map[int64]MemberRole {
		t.Helper()
		members, err := eventClient.GetEventMembers(eventId)
		require.NoError(t, err)
		roles := make(map[int64]MemberRole, len(members))
		for _, m := range members {
			roles[m.User.Id] = m.MemberRole
		}
		return roles
	}

	tests := []struct {
		name    string
		eventId int64
		userId  int64
		newRole MemberRole
		wantErr bool
		// The single role expected to change, if any. Every other role in
		// both events must still match the seed data.
		wantRole MemberRole
	}{
		{name: "Promote viewer to editor", eventId: 1, userId: 2, newRole: MemberRoleEditor, wantRole: MemberRoleEditor},
		{name: "Demote editor to viewer", eventId: 2, userId: 1, newRole: MemberRoleViewer, wantRole: MemberRoleViewer},
		{name: "Set the same role is a no-op", eventId: 1, userId: 4, newRole: MemberRoleViewer, wantRole: MemberRoleViewer},
		{name: "Pending member's role can be changed", eventId: 1, userId: 3, newRole: MemberRoleEditor, wantRole: MemberRoleEditor},
		{name: "Promoting a member to host is rejected", eventId: 1, userId: 2, newRole: MemberRoleHost, wantErr: true},
		{name: "Unknown role is rejected", eventId: 1, userId: 2, newRole: MemberRole("admin"), wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			restoreDBAfterTest(t) // each case starts from the seed data

			err := eventClient.UpdateEventMemberRole(tt.eventId, tt.userId, tt.newRole)
			if tt.wantErr {
				require.Error(t, err)
			} else {
				require.NoError(t, err)
			}

			// Only the targeted member in the targeted event may change.
			// The same user in the other event must keep their role.
			for eventId, seeded := range seededRoles {
				want := make(map[int64]MemberRole, len(seeded))
				for userId, role := range seeded {
					want[userId] = role
				}
				if !tt.wantErr && eventId == tt.eventId {
					want[tt.userId] = tt.wantRole
				}
				assert.Equal(t, want, rolesFor(t, eventId), "roles for event %d", eventId)
			}

			// GetEventMemberRole should agree with the member list.
			role, err := eventClient.GetEventMemberRole(tt.eventId, tt.userId)
			require.NoError(t, err)
			if tt.wantErr {
				assert.Equal(t, seededRoles[tt.eventId][tt.userId], role)
			} else {
				assert.Equal(t, tt.wantRole, role)
			}
		})
	}
}

func TestEventsGetStops(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	// Stops as seeded in sql/testdata/init-db.sql, in the order the query
	// should return them (fractional_index under "C" collation).
	bagEnd := EventStop{Id: 3, EventId: 2, FractionalIndex: "Zz", MapboxId: "mapbox_id_hobbiton", Name: "Bag End", Address: "3 Bagshot Row", Latitude: 47.6097, Longitude: -122.3422}
	prancingPony := EventStop{Id: 2, EventId: 2, FractionalIndex: "a0", MapboxId: "mapbox_id_bree", Name: "The Prancing Pony", Address: "2 Bree Road", Latitude: 47.6205, Longitude: -122.3493}
	rivendell := EventStop{Id: 1, EventId: 2, FractionalIndex: "a1", MapboxId: "mapbox_id_rivendell", Name: "Rivendell", Address: "1 Last Homely House", Latitude: 47.6062, Longitude: -122.3321}

	tests := []struct {
		name     string
		eventId  int64
		expected []EventStop
		// Member statuses per stop id. json_agg has no ORDER BY, so these
		// are compared by using each stop's ID as a key into a map
		expectedStatuses map[int64][]StopMemberStatus
	}{
		{
			name:     "Event 2 stops are ordered by fractional index",
			eventId:  2,
			expected: []EventStop{bagEnd, prancingPony, rivendell},
			expectedStatuses: map[int64][]StopMemberStatus{
				1: {
					{UserId: 2, ClerkId: "clerk_id_2", StopId: 1, StopStatus: Arrived},
					{UserId: 1, ClerkId: "clerk_id_1", StopId: 1, StopStatus: InProgress},
				},
				2: {},
				3: {
					{UserId: 4, ClerkId: "clerk_id_4", StopId: 3, StopStatus: NoShow},
				},
			},
		},
		{
			name:             "Event with no stops returns an empty list",
			eventId:          1,
			expected:         []EventStop{},
			expectedStatuses: map[int64][]StopMemberStatus{},
		},
		{
			name:             "Nonexistent event returns an empty list",
			eventId:          999,
			expected:         []EventStop{},
			expectedStatuses: map[int64][]StopMemberStatus{},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			stops, err := eventClient.GetEventStops(tt.eventId)
			require.NoError(t, err)
			require.Len(t, stops, len(tt.expected))

			for i := range stops {
				statuses := stops[i].StopMemberStatusArr

				for j := range statuses {
					statuses[j].StatusUpdatedAt = ""
				}
				assert.ElementsMatch(t, tt.expectedStatuses[stops[i].Id], statuses,
					"member statuses for stop %d", stops[i].Id)

				stops[i].StopMemberStatusArr = nil
			}

			assert.Equal(t, tt.expected, stops)
		})
	}
}

func TestEventsAddStop(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	stopA := EventStop{
		EventId:         1,
		FractionalIndex: "a0",
		MapboxId:        "mapbox_id_a",
		Name:            "Stop A",
		Address:         "Address A",
		Latitude:        150.0,
		Longitude:       100.0,
	}

	ctx := context.Background()
	savedStop, addStopErr := eventClient.AddEventStop(ctx, 1, stopA)
	require.NoError(t, addStopErr)

	// The returned row should match what we sent, plus a DB-assigned id.
	assert.NotZero(t, savedStop.Id)
	expected := stopA
	expected.Id = savedStop.Id
	assert.Equal(t, expected, savedStop)

	// And it should actually be persisted on event 1.
	stops, getStopsErr := eventClient.GetEventStops(1)
	require.NoError(t, getStopsErr)
	require.Len(t, stops, 1)

	persisted := stops[0]
	assert.Empty(t, persisted.StopMemberStatusArr, "new stop should have no member statuses")
	persisted.StopMemberStatusArr = nil
	assert.Equal(t, expected, persisted)
}

func TestEventsAddStopUniqueViolations(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)
	ctx := context.Background()

	stopA := EventStop{
		EventId:         1,
		FractionalIndex: "a0",
		MapboxId:        "mapbox_id_a",
		Name:            "Stop A",
		Address:         "Address A",
		Latitude:        150.0,
		Longitude:       100.0,
	}
	_, err := eventClient.AddEventStop(ctx, 1, stopA)
	require.NoError(t, err)

	t.Run("Same mapbox id is rejected", func(t *testing.T) {
		dup := stopA
		dup.FractionalIndex = "a1"
		_, err := eventClient.AddEventStop(ctx, 1, dup)
		assert.ErrorIs(t, err, ErrStopAlreadyExists)
	})

	t.Run("Same fractional index is rejected", func(t *testing.T) {
		collide := stopA
		collide.MapboxId = "mapbox_id_other"
		_, err := eventClient.AddEventStop(ctx, 1, collide)
		assert.ErrorIs(t, err, ErrFractionalIndexTaken)
	})
}

func TestEventsReorderStop(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)
	ctx := context.Background()

	stopA := EventStop{
		EventId:         1,
		FractionalIndex: "a0",
		MapboxId:        "mapbox_id_a",
		Name:            "Stop A",
		Address:         "Address A",
		Latitude:        150.0,
		Longitude:       100.0,
	}
	stopB := EventStop{
		EventId:         1,
		FractionalIndex: "a1",
		MapboxId:        "mapbox_id_b",
		Name:            "Stop B",
		Address:         "Address B",
		Latitude:        50.0,
		Longitude:       25.0,
	}

	savedA, err := eventClient.AddEventStop(ctx, 1, stopA)
	require.NoError(t, err)
	savedB, err := eventClient.AddEventStop(ctx, 1, stopB)
	require.NoError(t, err)

	// Several clients drag stop A to the same slot after stop B at the same time
	const numClients = 10
	const newIndex = "a2"

	var wg sync.WaitGroup
	results := make(chan ReorderStopResult, numClients)
	errs := make(chan error, numClients)

	start := make(chan struct{})
	for range numClients {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start // wait to release all clients together to maximize contention
			res, err := eventClient.ReorderEventStop(ctx, 1, savedA.Id, newIndex)
			if err != nil {
				errs <- err
				return // exit goroutine
			}
			results <- res
		}()
	}

	// Close the start channel to release clients
	close(start)
	wg.Wait()

	// Without closing these channels, the subsequent for loops would just hang to keep receiving data
	close(results)
	close(errs)

	for err := range errs {
		assert.NoError(t, err)
	}
	for res := range results {
		assert.Equal(t, ReorderStopResult{Id: savedA.Id, FractionalIndex: newIndex}, res)
	}

	// Stop A is now after stop B. Its other data is unchanged, and no
	// stop was duplicated or lost.
	stops, err := eventClient.GetEventStops(1)
	require.NoError(t, err)
	require.Len(t, stops, 2)

	assert.Equal(t, savedB.Id, stops[0].Id)
	assert.Equal(t, "a1", stops[0].FractionalIndex)

	movedA := stops[1]
	movedA.StopMemberStatusArr = nil
	expectedA := savedA
	expectedA.FractionalIndex = newIndex
	assert.Equal(t, expectedA, movedA)
}

func TestEventsUpdateActiveStop(t *testing.T) {
	restoreDBAfterTest(t)

	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	// Event 2 has seeded stops 1, 2 and 3 (see sql/testdata/init-db.sql).
	// User 2 is its host, so GetEventDetails can read it back.
	const eventId, hostId = int64(2), int64(2)
	stopOne, stopTwo := int64(1), int64(2)

	activeStopId := func(t *testing.T) int64 {
		t.Helper()
		event, err := eventClient.GetEventDetails(eventId, hostId)
		require.NoError(t, err)
		return event.ActiveStopId // NULL is read back as 0
	}

	require.Equal(t, int64(0), activeStopId(t), "event should start with no active stop")

	// Steps run in order and build on each other's state.
	steps := []struct {
		name     string
		stopId   *int64 // nil deactivates
		expected int64
	}{
		{name: "Activate stop 2", stopId: &stopTwo, expected: stopTwo},
		{name: "Switch active stop to stop 1", stopId: &stopOne, expected: stopOne},
		{name: "Deactivate the active stop", stopId: nil, expected: 0},
		{name: "Deactivating again is a no-op", stopId: nil, expected: 0},
		{name: "Reactivate stop 2 after deactivating", stopId: &stopTwo, expected: stopTwo},
	}

	for _, step := range steps {
		t.Run(step.name, func(t *testing.T) {
			require.NoError(t, eventClient.UpdateActiveStop(eventId, step.stopId))
			assert.Equal(t, step.expected, activeStopId(t))
		})
	}

	// Event 1 should be unaffected by changes to event 2.
	event1, err := eventClient.GetEventDetails(1, 1)
	require.NoError(t, err)
	assert.Equal(t, int64(0), event1.ActiveStopId)
}

func TestEventsDeleteStop(t *testing.T) {
	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)

	// Event 2 has seeded stops 1, 2 and 3, returned in the order 3, 2, 1
	// (see sql/testdata/init-db.sql). Stop 1 has two member statuses.
	stopIds := func(t *testing.T, eventId int64) []int64 {
		t.Helper()
		stops, err := eventClient.GetEventStops(eventId)
		require.NoError(t, err)
		ids := make([]int64, 0, len(stops))
		for _, s := range stops {
			ids = append(ids, s.Id)
		}
		return ids
	}

	memberStatusCount := func(t *testing.T, stopId int64) int {
		t.Helper()
		var n int
		err := TestManager.TestDB.Conn().Get(&n, `SELECT COUNT(*) FROM stop_member_status WHERE stop_id = $1`, stopId)
		require.NoError(t, err)
		return n
	}

	tests := []struct {
		name          string
		eventId       int64
		stopId        int64
		wantRemaining []int64 // event 2's stops after the delete
	}{
		{name: "Delete a stop", eventId: 2, stopId: 2, wantRemaining: []int64{3, 1}},
		{name: "Delete the first stop", eventId: 2, stopId: 3, wantRemaining: []int64{2, 1}},
		{name: "Delete the last stop", eventId: 2, stopId: 1, wantRemaining: []int64{3, 2}},
		// The delete is scoped by event, so a stop can't be removed through
		// an event it doesn't belong to. This is currently a silent no-op.
		{name: "Stop from another event is not deleted", eventId: 1, stopId: 2, wantRemaining: []int64{3, 2, 1}},
		{name: "Nonexistent stop is a no-op", eventId: 2, stopId: 999, wantRemaining: []int64{3, 2, 1}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			restoreDBAfterTest(t) // each case starts from the seed data

			require.NoError(t, eventClient.DeleteEventStop(tt.eventId, tt.stopId))
			assert.Equal(t, tt.wantRemaining, stopIds(t, 2))
		})
	}

	t.Run("Deleting a stop removes its member statuses", func(t *testing.T) {
		restoreDBAfterTest(t)

		require.Equal(t, 2, memberStatusCount(t, 1))
		require.NoError(t, eventClient.DeleteEventStop(2, 1))
		assert.Equal(t, 0, memberStatusCount(t, 1))
	})

	t.Run("Deleting the active stop clears the event's active stop", func(t *testing.T) {
		restoreDBAfterTest(t)

		activeStop := int64(2)
		require.NoError(t, eventClient.UpdateActiveStop(2, &activeStop))

		require.NoError(t, eventClient.DeleteEventStop(2, activeStop))

		event, err := eventClient.GetEventDetails(2, 2)
		require.NoError(t, err)
		assert.Equal(t, int64(0), event.ActiveStopId)
	})

	t.Run("Deleting an inactive stop keeps the active stop", func(t *testing.T) {
		restoreDBAfterTest(t)

		activeStop := int64(2)
		require.NoError(t, eventClient.UpdateActiveStop(2, &activeStop))

		require.NoError(t, eventClient.DeleteEventStop(2, 3))

		event, err := eventClient.GetEventDetails(2, 2)
		require.NoError(t, err)
		assert.Equal(t, activeStop, event.ActiveStopId)
	})
}

func TestEventsDeleteEvent(t *testing.T) {
	userClient := NewUserClient(TestManager.TestDB)
	eventClient := NewEventClient(TestManager.TestDB, userClient)
	ctx := context.Background()

	// Seed data: user 1 hosts event 1, user 2 hosts event 2. Event 2 has
	// stops 1-3, and stops 1 and 3 have member statuses.
	countRows := func(t *testing.T, query string, eventId int64) int {
		t.Helper()
		var n int
		require.NoError(t, TestManager.TestDB.Conn().Get(&n, query, eventId))
		return n
	}
	eventCount := func(t *testing.T, eventId int64) int {
		return countRows(t, `SELECT COUNT(*) FROM events WHERE id = $1`, eventId)
	}
	stopCount := func(t *testing.T, eventId int64) int {
		return countRows(t, `SELECT COUNT(*) FROM event_stops WHERE event_id = $1`, eventId)
	}
	memberCount := func(t *testing.T, eventId int64) int {
		return countRows(t, `SELECT COUNT(*) FROM event_members WHERE event_id = $1`, eventId)
	}
	notificationCount := func(t *testing.T, eventId int64) int {
		return countRows(t, `SELECT COUNT(*) FROM event_notifications WHERE event_id = $1`, eventId)
	}
	statusCount := func(t *testing.T) int {
		t.Helper()
		var n int
		require.NoError(t, TestManager.TestDB.Conn().Get(&n, `SELECT COUNT(*) FROM stop_member_status`))
		return n
	}

	t.Run("Host deletes the event and all of its child rows", func(t *testing.T) {
		restoreDBAfterTest(t)

		// Give the event an active stop and a notification that points at a
		// stop, so every foreign key into events and event_stops is exercised.
		activeStop := int64(1)
		require.NoError(t, eventClient.UpdateActiveStop(2, &activeStop))
		_, err := TestManager.TestDB.Conn().Exec(
			`INSERT INTO event_notifications(event_id, stop_id, actor_id, type, new_status) VALUES (2, 1, 1, 'stop_status', 'arrived')`)
		require.NoError(t, err)

		require.Equal(t, 3, statusCount(t))
		require.Equal(t, 1, notificationCount(t, 2))

		_, err = eventClient.DeleteEvent(ctx, 2, 2)
		require.NoError(t, err)

		assert.Equal(t, 0, eventCount(t, 2))
		assert.Equal(t, 0, stopCount(t, 2))
		assert.Equal(t, 0, memberCount(t, 2))
		assert.Equal(t, 0, notificationCount(t, 2))
		assert.Equal(t, 0, statusCount(t)) // all seeded statuses belong to event 2's stops

		// Event 1 is untouched.
		assert.Equal(t, 1, eventCount(t, 1))
		assert.Equal(t, 4, memberCount(t, 1))
	})

	tests := []struct {
		name    string
		eventId int64
		userId  int64
	}{
		{name: "Non-host member cannot delete the event", eventId: 2, userId: 1},
		{name: "Host of another event cannot delete the event", eventId: 1, userId: 2},
		{name: "Nonexistent event", eventId: 999, userId: 1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			restoreDBAfterTest(t)

			_, err := eventClient.DeleteEvent(ctx, tt.eventId, tt.userId)
			assert.ErrorIs(t, err, ErrEventNotFound)

			assert.Equal(t, 1, eventCount(t, 1))
			assert.Equal(t, 1, eventCount(t, 2))
			assert.Equal(t, 3, stopCount(t, 2))
		})
	}
}
