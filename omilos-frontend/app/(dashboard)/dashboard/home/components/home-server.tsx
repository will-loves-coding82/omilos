import { auth, currentUser } from "@clerk/nextjs/server";
import { getEventsForUser } from "@/app/actions/event-actions";
import { toClientEvent } from "@/app/types/client-types";
import { HomeClient } from "./home-client";

export async function HomeServer() {
  const { userId } = await auth();
  if (!userId) return <p>Could not load user</p>

  const [user, response] = await Promise.all([
    currentUser(),
    getEventsForUser(userId),
  ]);

  return (
    <HomeClient
      firstName={user?.firstName ?? user?.username ?? null}
      events={response.data.events.map(toClientEvent)}
      eventsFailed={!response.success}
    />
  )
}
