"use server";

import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { eventDetailsSchema } from "../(dashboard)/dashboard/events/schemas";
import { API_ROUTES } from "../constants";
import { ClientEventStop } from "../types/client-types";
import { apiFetch } from "./utils";
import { publishEventMessage } from "./realtime";
import { ActionResponse } from "./action-types";
import { Event, EventMember, EventStop, MemberRole, StopStatus } from "../types/api-types";
import { da, fr } from "zod/v4/locales";

export async function getEventsForUser(clerkId: string | null): Promise<ActionResponse<{ events: Event[] }>> {
  if (!clerkId) {
    return { success: false, data: { events: [] }, message: "Not authenticated" };
  }

  try {
    const res = await apiFetch(API_ROUTES.events.list, {
      method: "GET"
    })

    if (!res.ok) {
      return {
        success: false,
        message: "Failed to fetch events",
        data: { events: [] }
      }
    }

    const { data } = await res.json()
    return {
      success: true,
      data: { events: data.events }
    }
  } catch (err) {
    console.error("Error fetching events:", err)
    return {
      success: false,
      message: "Failed to fetch events",
      data: { events: [] }
    }
  }
}

export async function createNewEvent(prevState: ActionResponse<Partial<Event>>, formData: FormData): Promise<ActionResponse<Partial<Event>>> {
  const { userId: clerkId } = await auth();

  if (!clerkId) {
    return { success: false, data: prevState.data, message: "Not authenticated" };
  }

  const parsed = eventDetailsSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") || undefined,
    date: formData.get("date")
  });

  const memberIds = formData.getAll("inviteeIds").map(Number).filter(id => !Number.isNaN(id));

  if (!parsed.success) {
    return {
      success: false,
      data: prevState.data,
      message: "Invalid event details",
      error: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const coverImage = formData.get("coverImage")

  try {
    let imageUrl: string | undefined

    if (coverImage instanceof File && coverImage.size > 0) {
      // Generate a presigned URL to upload to S3
      const presignRes = await apiFetch(API_ROUTES.presign.create(coverImage.name))
      if (!presignRes.ok) {
        return {
          success: false,
          data: prevState.data,
          message: "Failed to fetch presigned url",
        }
      }

      const { data: presignData } = await presignRes.json()
      const presigned_url = presignData.presigned_url

      // Upload directly to S3 using the presigned URL, which carries its own
      // auth via signed query params — apiFetch would attach our Clerk bearer
      // token, which S3 rejects since it wasn't part of the signed request.
      const imageBytes = await coverImage.arrayBuffer()
      const uploadRes = await fetch(presigned_url, {
        method: "PUT",
        headers: { "Content-Type": coverImage.type },
        body: imageBytes,
      })

      if (!uploadRes.ok) {
        const body = await uploadRes.text()
        console.error("S3 upload failed:", uploadRes.status, body)
        return {
          success: false,
          data: prevState.data,
          message: "Failed to upload cover image",
        }
      }

      imageUrl = presigned_url.split("?")[0]
    }

    // Save the new event in the database
    const res = await apiFetch(API_ROUTES.events.create, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      // No need to add host id since this is handled via the clerk token
      body: JSON.stringify({
        title: parsed.data.title,
        description: parsed.data.description,
        image_url: imageUrl,
        date: parsed.data.date,
        member_ids: memberIds,
      })
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Event creation failed:", res.status, body)
      return {
        success: false,
        data: prevState.data,
        message: "Failed to create event",
      };
    }

    const { data } = await res.json()

    return {
      success: true,
      data: {
        title: parsed.data.title,
        description: parsed.data.description,
        slug: data.slug,
      },
    };
  }
  catch (err) {
    console.error("Error creating event:", err)
    return {
      success: false,
      data: prevState.data,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    };
  }
}

export async function getEventDetails(slug: string): Promise<ActionResponse<{ event: Event | null }>> {
  try {
    const res = await apiFetch(API_ROUTES.events.details(slug), { method: "GET" })

    if (res.status === 404) {
      return { success: false, data: { event: null }, message: "not_found" }
    }

    // The backend returns 403 { status: "removed_from_event" } when a host removed this user
    if (res.status === 403) {
      const body = await res.json().catch(() => null)
      if (body?.status === "removed_from_event") {
        return { success: false, data: { event: null }, message: "removed_from_event" }
      }
    }

    if (!res.ok) {
      const body = await res.text()
      console.error("Get event detailed failed:", res.status, body)
      return { success: false, data: { event: null }, message: "Failed to fetch event details" }
    }

    const { data } = await res.json()
    return { success: true, data: { event: data.event } }
  } catch (err) {
    const isAbort = err instanceof Error && (err.name === "AbortError" || err.message.includes("aborted"))
    if (!isAbort) console.error("Error fetching event details:", err)
    return {
      success: false,
      data: { event: null },
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function getEventMembers(eventId: number): Promise<ActionResponse<{ members: EventMember[] }>> {
  try {
    const res = await apiFetch(API_ROUTES.events.members.list(eventId), { method: "GET" })

    if (!res.ok) {
      const body = await res.text()
      console.error("Get event members failed:", res.status, body)
      return { success: false, data: { members: [] }, message: "Failed to fetch event members" }
    }

    const { data } = await res.json()
    return { success: true, data: { members: data.members } }
  } catch (err) {
    console.error("Error getting event stops:", err)
    return {
      success: false,
      data: { members: [] },
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function updateEventMemberRole(eventId: number, memberId: number, newRole: Omit<MemberRole, 'host'>): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.members.role(eventId), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ member_id: memberId, new_role: newRole }),
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Update event member role failed:", res.status, body)
      return {
        success: false,
        data: null,
        message: "Failed to update event member role",
      }
    }

    // Tell the affected member (and everyone's member list) that the role changed
    await publishEventMessage(eventId, { type: "role", userId: memberId, newRole: newRole as MemberRole })

    return {
      success: true,
      data: null,
    }
  } catch (err) {
    console.error("Error updating event member role:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function removeEventMember(eventId: number, userId: number): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.members.remove(eventId, userId), {
      method: "DELETE",
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Remove event member failed:", res.status, body)
      return {
        success: false,
        data: null,
        message: res.status === 404 ? "Member not found or can't be removed" : "Failed to remove event member",
      }
    }

    // Refresh everyone's member list
    await publishEventMessage(eventId, { type: "members" })

    return {
      success: true,
      data: null,
    }
  } catch (err) {
    console.error("Error removing event member:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function inviteEventMember(eventId: number, userId: number): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.members.invite(eventId), {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ user_id: userId }),
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Invite event member failed:", res.status, body)
      return {
        success: false,
        data: null,
        message: "Failed to invite user",
      }
    }

    return {
      success: true,
      data: null,
    }
  } catch (err) {
    console.error("Error inviting event member:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function updateEventDetails(eventId: number, formData: FormData): Promise<ActionResponse<{ image_url?: string } | null>> {
  const parsed = eventDetailsSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") || undefined,
    date: formData.get("date"),
  });

  if (!parsed.success) {
    return {
      success: false,
      data: null,
      message: "Invalid event details",
      error: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const coverImage = formData.get("coverImage")
  // The caller sends back the event's current image_url so an edit that doesn't
  // touch the cover image leaves it intact rather than clearing the column.
  let imageUrl = (formData.get("currentImageUrl") as string | null) ?? ""

  try {
    if (coverImage instanceof File && coverImage.size > 0) {
      // Generate a presigned URL to upload to S3
      const presignRes = await apiFetch(API_ROUTES.presign.create(coverImage.name))
      if (!presignRes.ok) {
        return { success: false, data: null, message: "Failed to fetch presigned url" }
      }

      const { data: presignData } = await presignRes.json()
      const presigned_url = presignData.presigned_url

      // Upload directly to S3 using the presigned URL, which carries its own
      // auth via signed query params — apiFetch would attach our Clerk bearer
      // token, which S3 rejects since it wasn't part of the signed request.
      const imageBytes = await coverImage.arrayBuffer()
      const uploadRes = await fetch(presigned_url, {
        method: "PUT",
        headers: { "Content-Type": coverImage.type },
        body: imageBytes,
      })

      if (!uploadRes.ok) {
        const body = await uploadRes.text()
        console.error("S3 upload failed:", uploadRes.status, body)
        return { success: false, data: null, message: "Failed to upload cover image" }
      }

      imageUrl = presigned_url.split("?")[0]
    }

    const res = await apiFetch(API_ROUTES.events.update(eventId), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        title: parsed.data.title,
        description: parsed.data.description ?? "",
        date: parsed.data.date,
        image_url: imageUrl,
      })
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Update event details failed:", res.status, body)
      return { success: false, data: null, message: "Failed to update event details" }
    }

    await publishEventMessage(eventId, { type: "event" })
    return { success: true, data: { image_url: imageUrl || undefined } }
  } catch (err) {
    console.error("Error updating event details:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function deleteEvent(eventId: number): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.deleteEvent(eventId), {
      method: "DELETE",
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Delete event failed:", res.status, body)
      return { success: false, data: null, message: "Failed to delete event" }
    }

    // Tell everyone who has the event open that it's gone
    await publishEventMessage(eventId, { type: "event_deleted" })
    return { success: true, data: null }
  } catch (err) {
    console.error("Error deleting event:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function getEventStops(eventId: number): Promise<ActionResponse<{ stops: EventStop[] }>> {
  try {
    const res = await apiFetch(API_ROUTES.events.stops.list(eventId), { method: "GET" })

    if (!res.ok) {
      const body = await res.text()
      console.error("Get event detailed failed:", res.status, body)
      return { success: false, data: { stops: [] }, message: "Failed to fetch event details" }
    }

    const { data } = await res.json()
    console.log(data)
    return { success: true, data: { stops: data.stops } }
  } catch (err) {
    console.error("Error getting event stops:", err)
    return {
      success: false,
      data: { stops: [] },
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function addEventStop(
  eventId: number,
  stop: ClientEventStop,
): Promise<ActionResponse<{ newStop: EventStop } | null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.stops.create(eventId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stop),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error("Add event stop failed:", res.status, body);
      return {
        success: false,
        data: null,
        message: res.status === 409 ? "Stop already added" : "Failed to add stop",
      };
    }

    const { data } = await res.json();
    await publishEventMessage(eventId, { type: "stops" });
    return { success: true, data: { newStop: data.new_stop } };
  } catch (err) {
    console.error("Error adding event stop:", err);
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    };
  }
}

export type ReorderStopResult = { id: number; fractional_index: string };

export type ReorderStopResponse = ActionResponse<ReorderStopResult | null, { conflict?: boolean }>;

export async function reorderEventStop(eventId: number, stopId: number, fractionalIndex: string): Promise<ReorderStopResponse> {
  try {
    const res = await apiFetch(API_ROUTES.events.stops.reorder(eventId, stopId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fractional_index: fractionalIndex }),
    });

    if (res.status === 409) {
      return { success: false, conflict: true, message: "Stop order changed", data: null };
    }
    if (!res.ok) {
      console.error("Move stop failed:", res.status, await res.text());
      return { success: false, conflict: false, message: "Failed to move stop", data: null };
    }

    const { data } = await res.json(); // httpio wraps the body in { data }
    await publishEventMessage(eventId, { type: "stops" });
    return { success: true, data };
  } catch (err) {
    return {
      data: null,
      success: false,
      conflict: false,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    };
  }
}

export async function setActiveEventStop(eventId: number, stopId: number | null): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.activeStop(eventId), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ stop_id: stopId }),
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Set active event stop failed:", res.status, body)
      return {
        success: false,
        data: null,
        message: "Failed to set active stop",
      }
    }

    // active_stop_id lives on the event, not the stop list
    await publishEventMessage(eventId, { type: "event" })

    return {
      success: true,
      data: null,
    }
  } catch (err) {
    console.error("Error setting active event stop:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

export async function deleteEventStop(eventId: number, stopId: number): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.stops.deleteStop(eventId, stopId), {
      method: "DELETE"
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Delete event stop failed:", res.status, body)
      return {
        success: false,
        data: null,
        message: "Failed to delete stop"
      }
    }

    await publishEventMessage(eventId, { type: "stop_deleted" })

    return {
      success: true,
      data: null
    }
  }
  catch (err) {
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred"
    }
  }
}

export async function updateStopMemberStatus(eventId: number, stopId: number, status: StopStatus): Promise<ActionResponse<null>> {
  try {
    const res = await apiFetch(API_ROUTES.events.stops.setMemberStatus(eventId, stopId), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ stop_status: status }),
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("Update stop member status failed:", res.status, body)
      return {
        success: false,
        data: null,
        message: "Failed to update stop status",
      }
    }

    // Member statuses are stored on each stop (stop_member_status_arr)
    await publishEventMessage(eventId, { type: "stops" })

    return {
      success: true,
      data: null,
    }
  } catch (err) {
    console.error("Error updating stop member status:", err)
    return {
      success: false,
      data: null,
      message: err instanceof Error ? err.message : "An unknown error occurred",
    }
  }
}

