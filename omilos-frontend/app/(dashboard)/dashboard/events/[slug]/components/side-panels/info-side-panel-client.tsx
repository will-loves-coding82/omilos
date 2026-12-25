"use client";

import { ClientEvent, ClientEventMember } from "@/app/types/client-types"
import { Calendar, ImageUp, Loader2, Trash2, X } from "lucide-react"
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAbility } from "@casl/react";
import { AppAbility, Can } from "@/app/providers/ability-provider";
import { updateEventDetails } from "@/app/actions/event-actions";
import { eventKey } from "@/app/providers/query-keys";
import DatePicker from "@/app/components/date-picker";
import { formatEventDate, parseEventDate, toEventDateString } from "@/app/utils";

export type EventDetailsSidePanelProps = {
  event: ClientEvent,
  members: ClientEventMember[],
  isOpen: boolean,
  onDismiss: () => void,
  onDeleteEvent: () => void,
}

export default function EventDetailsSidePanel({ event, members, isOpen, onDismiss, onDeleteEvent }: EventDetailsSidePanelProps) {
  const ability = useAbility<AppAbility>();
  const canEdit = ability.can("update", "Event");

  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(event.title);
  const [description, setDescription] = useState(event.description ?? "");
  const [date, setDate] = useState<Date | undefined>(parseEventDate(event.date));
  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Re-sync the fields whenever the event changes underneath us (another
  // client's edit landing, or our own save being confirmed by the server).
  // Adjusting during render rather than in an effect avoids a cascading render.
  const serverSnapshot = `${event.title}${event.description ?? ""}${event.date}${event.image_url ?? ""}`;
  const [syncedSnapshot, setSyncedSnapshot] = useState(serverSnapshot);
  if (syncedSnapshot !== serverSnapshot) {
    setSyncedSnapshot(serverSnapshot);
    setTitle(event.title);
    setDescription(event.description ?? "");
    setDate(parseEventDate(event.date));
    setCoverImage(null);
    setCoverPreview(null);
    setError(null);
  }

  // Object URLs for the local cover preview have to be released by hand.
  useEffect(() => {
    if (!coverPreview) return;
    return () => URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  const isDirty =
    title !== event.title ||
    description !== (event.description ?? "") ||
    date?.getTime() !== parseEventDate(event.date)?.getTime() ||
    coverImage !== null;

  const saveMtn = useMutation({
    mutationFn: async () => {
      if (!date) throw new Error("Date is required");

      const formData = new FormData();
      formData.set("title", title);
      formData.set("description", description);
      formData.set("date", toEventDateString(date));
      formData.set("currentImageUrl", event.image_url ?? "");
      if (coverImage) formData.set("coverImage", coverImage);

      const res = await updateEventDetails(event.id, formData);
      if (!res.success) throw new Error(res.message ?? "Failed to save changes");
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ClientEvent>(eventKey(event.slug), (old) =>
        old && date ? { ...old, title, description, date: toEventDateString(date), image_url: data?.image_url } : old,
      );
      setCoverImage(null);
      setCoverPreview(null);
      setError(null);
    },
    onError: (err: Error) => setError(err.message),
  });

  function onPickCoverImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverImage(file);
    setCoverPreview(URL.createObjectURL(file));
  }

  function onCancel() {
    setTitle(event.title);
    setDescription(event.description ?? "");
    setDate(parseEventDate(event.date));
    setCoverImage(null);
    setCoverPreview(null);
    setError(null);
  }

  const displayedImage = coverPreview ?? event.image_url;

  return (
    <div
      className={`absolute top-4 left-3 right-3 z-20 md:left-auto h-fit max-h-[calc(100%-2rem)] bg-bg-primary md:w-[440px] md:max-h-[600px] flex flex-col gap-4 shadow-md rounded-2xl transition-transform duration-300
        ${isOpen ? 'translate-x-0' : 'translate-x-[calc(100%+1rem)]'}
      `}
    >
      <span className="flex w-full justify-between items-start gap-4 pt-4 px-4 shrink-0">
        {canEdit ?
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Event title"
            className="text-md font-medium text-text-primary bg-transparent rounded-md px-2 py-1 -mx-1 w-full hover:bg-bg-secondary focus:bg-bg-secondary focus:outline-none focus:ring-1 focus:ring-border-primary transition-colors"
          />
          :
          <h3 className="text-md font-medium text-text-primary">{event.title}</h3>
        }
        <button onClick={onDismiss} id="dismiss-btn" className="bg-button-secondary hover:cursor-pointer hover:bg-bg-tertiary rounded-md p-2 w-fit h-fit flex justify-center items-center shrink-0"><X strokeWidth={3} size={16} /></button>
      </span>

      <div className="flex flex-col gap-4 py-4 overflow-y-auto min-h-0">
        <div className="flex flex-col gap-3 px-4">
          {displayedImage &&
            <div className="relative group h-44 w-full shrink-0">
              {coverPreview ?
                <img alt="event cover image preview" src={coverPreview} className="rounded-lg h-full w-full object-cover" />
                :
                <Image alt="event cover image" width={440} height={176} src={displayedImage} className="rounded-lg h-full w-full object-cover" />
              }
              {canEdit &&
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute inset-0 flex items-center justify-center gap-2 rounded-lg bg-black/50 text-white text-sm opacity-0 group-hover:opacity-100 transition-opacity hover:cursor-pointer"
                >
                  <ImageUp size={16} />
                  Change cover image
                </button>
              }
            </div>
          }

          {canEdit && !displayedImage &&
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-2 w-full py-6 rounded-lg border border-dashed border-border-primary text-text-secondary text-sm hover:bg-bg-secondary hover:cursor-pointer transition-colors"
            >
              <ImageUp size={16} />
              Add cover image
            </button>
          }

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={onPickCoverImage}
            className="hidden"
          />

          <div className="bg-bg-secondary rounded-lg p-3 justify-between w-full">
            {canEdit ?
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Add a description"
                aria-label="Event description"
                className="text-sm text-text-secondary bg-transparent w-full resize-none focus:outline-none"
              />
              :
              <p className="text-sm text-text-secondary">{event.description}</p>
            }
          </div>
        </div>

        {/* Host and event date */}
        <div className="flex w-full items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-2 min-w-0">
            {members.filter(m => m.user.id === event.host_id).map((m) =>
              m.user.image_url?.length ?
                <Image
                  key={m.user.id}
                  className="rounded-full w-7 h-7 object-cover shrink-0"
                  height={32}
                  width={32}
                  alt="user profile"
                  src={m.user.image_url} />
                :
                <div key={m.user.id} className="h-8 w-8 shrink-0 rounded-full bg-bg-secondary flex items-center justify-center text-xs font-medium text-secondary">
                  {m.user.first_name[0] + m.user.last_name[0]}
                </div>
            )}

            {members?.filter(m => m.user.id === event.host_id).map((m) =>
              <div key={m.user.clerk_id} className="min-w-0">
                <p className="text-text-primary text-sm font-medium">Hosted by</p>
                <p className="text-text-secondary text-sm truncate">{m.user.first_name + " " + m.user.last_name}</p>
              </div>
            )}
          </div>

          <div className="shrink-0">
            {canEdit ?
              <DatePicker
                value={date}
                onChange={setDate}
                className="bg-bg-secondary shadow-sm rounded-md w-fit px-4 py-2 flex items-center gap-2 text-sm text-text-secondary hover:bg-bg-tertiary hover:cursor-pointer transition-colors"
              />
              :
              <div className="bg-bg-secondary shadow-sm rounded-md w-fit px-4 py-1 flex items-center gap-2">
                <Calendar size={16} className="text-text-secondary" />
                <p className="text-sm text-text-secondary">{formatEventDate(event.date)}</p>
              </div>
            }
          </div>
        </div>

        {/* Host-only, matching the backend's Event:delete rule */}
        <Can I="delete" a="Event">
          <hr className="w-full h-[2px] border-1 border-border-primary"></hr>
          {/* Cancel and Save changes take its place while there are unsaved edits */}
          {!isDirty &&
            <div className="px-4">
              <button
                onClick={onDeleteEvent}
                className="w-full bg-button-secondary rounded-md text-text-danger text-sm px-4 py-2 flex justify-center items-center gap-2 hover:bg-bg-tertiary hover:cursor-pointer transition-colors"
              >
                <Trash2 size={16} />
                Delete event
              </button>
            </div>
          }
        </Can>
      </div>

      {canEdit && isDirty &&
        <div className="flex flex-col gap-2 pb-2 px-4 pb-4 -mt-2 shrink-0">
          {error && <p className="text-xs text-text-danger">{error}</p>}
          <div className="flex justify-end items-center gap-2">
            <button
              onClick={onCancel}
              disabled={saveMtn.isPending}
              className="w-full bg-button-secondary rounded-md text-text-danger text-center text-sm px-4 py-2 hover:cursor-pointer transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={() => saveMtn.mutate()}
              disabled={saveMtn.isPending || title.trim().length === 0}
              className="w-full bg-bg-info rounded-md text-white text-center text-sm px-4 py-2 flex justify-center items-center gap-2 hover:cursor-pointer disabled:opacity-50"
            >
              {saveMtn.isPending && <Loader2 size={14} className="animate-spin" />}
              Save changes
            </button>
          </div>
        </div>
      }
    </div>
  )
}
