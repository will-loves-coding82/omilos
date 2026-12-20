/**
 * The Omilos mark. It inherits the surrounding text color, so it works on light and dark backgrounds.
 * Hidden from screen readers because it always sits next to the "Omilos" wordmark.
 */
export function Logo({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 287 287"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <path d="M92.5806 143.5C92.5806 169.065 71.8558 189.79 46.2903 189.79C20.7249 189.79 0 169.065 0 143.5C0 117.935 20.7249 97.2097 46.2903 97.2097C71.8558 97.2097 92.5806 117.935 92.5806 143.5Z" />
      <path d="M189.79 240.71C189.79 266.275 169.065 287 143.5 287C117.935 287 97.2097 266.275 97.2097 240.71C97.2097 215.144 117.935 194.419 143.5 194.419C169.065 194.419 189.79 215.144 189.79 240.71Z" />
      <path d="M287 143.5C287 169.065 266.275 189.79 240.71 189.79C215.144 189.79 194.419 169.065 194.419 143.5C194.419 117.935 215.144 97.2097 240.71 97.2097C266.275 97.2097 287 117.935 287 143.5Z" />
      <path d="M189.79 46.2903C189.79 71.8558 169.065 92.5806 143.5 92.5806C117.935 92.5806 97.2097 71.8558 97.2097 46.2903C97.2097 20.7249 117.935 0 143.5 0C169.065 0 189.79 20.7249 189.79 46.2903Z" />
    </svg>
  );
}
