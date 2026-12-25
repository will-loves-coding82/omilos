import Image from "next/image";
import { Calendar, UserGroup } from "lucide-react";
import clsx from "clsx";
import { ClientEvent } from "@/app/types/client-types";
import { formatEventDate } from "@/app/utils";

// The host's avatar and name, shown on both the grid card and the list row
export function EventHost({ event, size = "md" }: { event: ClientEvent, size?: "sm" | "md" }) {
  const host = event.members.find(m => m.user.id === event.host_id)?.user;
  if (!host) return null;

  const avatarClass = size === "sm" ? "w-5 h-5" : "w-6 h-6";

  return (
    <div className="flex items-center gap-2 min-w-0">
      {host.image_url?.length ?
        <Image
          className={clsx("rounded-full object-cover shrink-0", avatarClass)}
          height={32}
          width={32}
          alt=""
          src={host.image_url} />
        :
        <div className={clsx("rounded-full bg-bg-secondary flex items-center justify-center text-[10px] font-medium text-text-secondary shrink-0", avatarClass)}>
          {host.first_name[0] + host.last_name[0]}
        </div>
      }
      <p className={clsx("text-text-secondary truncate", size === "sm" ? "text-xs" : "text-sm")}>
        {host.first_name + " " + host.last_name}
      </p>
    </div>
  )
}

export function EventTags({ event }: { event: ClientEvent }) {
  return (
    <span className="flex flex-wrap gap-2">
      <div className="bg-bg-secondary shadow-sm rounded-md w-fit py-1 px-2 flex items-center gap-1">
        <Calendar size={16} className="text-text-secondary" aria-hidden="true" />
        <p className="text-xs text-text-secondary">{formatEventDate(event.date)}</p>
      </div>

      <div className="bg-bg-secondary shadow-sm rounded-md w-fit py-1 px-2 flex items-center gap-1">
        <UserGroup size={16} className="text-text-secondary" aria-hidden="true" />
        <p className="text-xs text-text-secondary">{event.members.length + " going"}</p>
      </div>
    </span>
  )
}
