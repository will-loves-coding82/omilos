"use client";


import { Calendar, User, PanelLeftClose, PanelLeftOpen, Bell, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { ClientInvite } from "@/app/types/client-types";
import { Logo } from "@/app/components/logo";
import { SidebarProvider } from "./context/sidebar-context";

export type SidebarClientProps = {
  pendingInviteCount: number
  children: ReactNode
}

export default function SidebarClient({pendingInviteCount, children} : SidebarClientProps) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(true);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  // Expose the sidebar's current width as a CSS variable so overlays
  // rendered elsewhere (e.g. the map's search box) can offset around it
  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 768px)');

    const updateSidebarWidth = () => {
      document.documentElement.style.setProperty(
        '--sidebar-width',
        mediaQuery.matches ? (isOpen ? '224px' : '80px') : '0px'
      );
    };

    updateSidebarWidth();
    mediaQuery.addEventListener('change', updateSidebarWidth);

    return () => mediaQuery.removeEventListener('change', updateSidebarWidth);
  }, [isOpen]);

  return (
    <SidebarProvider openMobileMenu={() => setIsMobileOpen(true)}>
      {/* Only the width animates. The logo and labels stay mounted and fade, so they never change the layout mid-transition */}
      <nav className={clsx(
        "hidden md:flex flex-col h-full relative z-20 shrink-0 bg-bg-secondary border-r border-border-primary transition-[width] duration-300 ease-in-out motion-reduce:transition-none",
        isOpen ? "w-[224px]" : "w-[80px]"
      )}>
        <section className={clsx(
          "h-[var(--header-height)] shrink-0 flex items-center pl-4 transition-[padding] duration-300 ease-in-out motion-reduce:transition-none",
          isOpen ? "pr-4" : "pr-6"
        )}>
            <Link
              href="/"
              className={clsx(
                "flex flex-1 min-w-0 items-center gap-3 overflow-hidden whitespace-nowrap font-medium text-text-primary transition-[opacity,visibility] duration-200 motion-reduce:transition-none",
                !isOpen && "invisible opacity-0"
              )}
            >
              <Logo size={20} className="shrink-0" /><p className="text-md">Omilos</p>
            </Link>
            <button
              className="shrink-0 p-1.5 rounded-md text-text-secondary hover:bg-bg-tertiary hover:cursor-pointer"
              onClick={(e) => {
                e.preventDefault()
                setIsOpen(!isOpen)
              }}
              aria-label={isOpen ? "Collapse navigation" : "Expand navigation"}
              aria-expanded={isOpen}
              >
              {isOpen ? <PanelLeftClose size={20} strokeWidth={2} /> : <PanelLeftOpen size={20} strokeWidth={2} />}
            </button>
          </section>

          <section className="flex flex-col m-4 gap-1">
            <SidebarLink pathname={pathname} title={"Events"} isOpen={isOpen} icon={<Calendar size={18}/>} />
            <SidebarLink badgeCount={pendingInviteCount} pathname={pathname} title={"Invitations"} isOpen={isOpen} icon={<Bell size={18}/>} />
            <SidebarLink pathname={pathname} title={"Profile"} isOpen={isOpen} icon={<User size={18}/>} />
          </section>
      </nav>

      <AnimatePresence>
        {isMobileOpen && (
          <>
            <motion.div
              className="md:hidden fixed inset-0 bg-black/40 z-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileOpen(false)}
            />
            <motion.nav
              className="md:hidden fixed top-0 left-0 h-full w-[224px] bg-bg-secondary shadow-md z-50 flex flex-col"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.25 }}
            >
              <section className="h-[var(--header-height)] shrink-0 flex items-center justify-between p-4">
                <Link href="/" className="flex items-center gap-3 font-medium text-text-primary"><Logo size={20} className="shrink-0" /><p className="text-md">Omilos</p></Link>
                <button
                  className="p-1.5 rounded-md text-text-secondary hover:bg-bg-tertiary hover:cursor-pointer"
                  onClick={() => setIsMobileOpen(false)}
                  aria-label="Close navigation"
                >
                  <X size={20} />
                </button>
              </section>

              <section className="flex flex-col m-4 gap-1">
                <SidebarLink pathname={pathname} title={"Events"} isOpen={true} icon={<Calendar size={18}/>} onNavigate={() => setIsMobileOpen(false)} />
                <SidebarLink badgeCount={pendingInviteCount} pathname={pathname} title={"Invitations"} isOpen={true} icon={<Bell size={18}/>} onNavigate={() => setIsMobileOpen(false)} />
                <SidebarLink pathname={pathname} title={"Profile"} isOpen={true} icon={<User size={18}/>} onNavigate={() => setIsMobileOpen(false)} />
              </section>
            </motion.nav>
          </>
        )}
      </AnimatePresence>

      {children}
    </SidebarProvider>
  )
}


type SidebarLinkProps = {
  title: string,
  icon: React.ReactNode,
  pathname: string,
  isOpen: boolean,
  badgeCount?: number,
  onNavigate?: () => void,
}

function SidebarLink({pathname, title, isOpen, icon, badgeCount, onNavigate}: SidebarLinkProps) {
  const isActive = pathname.toLocaleLowerCase().split("/").includes(title.toLocaleLowerCase());
  return (
    <Link
      href={`/dashboard/${title.toLocaleLowerCase()}`}
      onClick={onNavigate}
      className={clsx(
        "flex h-9 w-full items-center rounded-md px-3.5 text-sm font-medium transition-colors duration-200 hover:cursor-pointer hover:bg-bg-tertiary",
        isActive ? "bg-bg-tertiary text-text-primary" : "text-text-secondary"
      )}
    >
      <div className="flex w-full items-center gap-2">
        <span className="shrink-0">
          <SidebarBadge count={badgeCount} isActive={isActive} />
          {icon}
        </span>
        <span className={clsx(
          "min-w-0 overflow-hidden whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none",
          !isOpen && "opacity-0"
        )}>
          {title}
        </span>
      </div>
    </Link>
  )
}

type SidebarBadgeProps = {
  count?: number,
  isActive?: boolean,
}

function SidebarBadge({count, isActive}: SidebarBadgeProps) {
  if (!count || count <= 0) return null;

  return (
    <p className={`h-[18px] w-[18px] absolute border-box translate-x-[8px] translate-y-[-9px] flex justify-center items-center border-2 ${isActive ? "border-bg-tertiary" : "border-badge-border"} bg-badge-bg rounded-full text-[10px] text-badge-text`}>
      {count}
    </p>
  )
}