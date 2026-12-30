import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function strokeIcon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function HistoryIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3 8.5" />
        <path d="M3 3.5v5h5" />
        <path d="M12 7.5V12l3 2" />
      </>
    ),
  });
}

export function ChatIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H7l-4 2V11.5a8.5 8.5 0 0 1 8.5-8.5h1A8.5 8.5 0 0 1 21 11.5Z" />
    ),
  });
}

export function ToolsIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
        <path d="M1.5 14h5M9.5 8h5M17.5 16h5" />
      </>
    ),
  });
}

export function PlusIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M12 5v14M5 12h14" />
      </>
    ),
  });
}

export function TrashIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M3.5 6h17" />
        <path d="M8.5 6V4h7v2" />
        <path d="M6 6l1 14h10l1-14" />
        <path d="M10 11v5M14 11v5" />
      </>
    ),
  });
}

export function CloseIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: <path d="M6 6l12 12M18 6L6 18" />,
  });
}

export function ArrowLeftIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M19 12H5" />
        <path d="M11 18l-6-6 6-6" />
      </>
    ),
  });
}

export function ArrowRightIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M5 12h14" />
        <path d="M13 6l6 6-6 6" />
      </>
    ),
  });
}

export function ChevronDownIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: <path d="M6 9l6 6 6-6" />,
  });
}

export function SendIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M12 19V5" />
        <path d="M6 11l6-6 6 6" />
      </>
    ),
  });
}

export function StopIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" />,
  });
}

export function HelpIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.5 9.2a2.6 2.6 0 1 1 4.3 2c-.8.7-1.8 1.1-1.8 2.3" />
        <path d="M12 17h.01" />
      </>
    ),
  });
}

export function ShieldIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M12 3l7 3v5.2c0 4.4-2.9 7.8-7 9.8-4.1-2-7-5.4-7-9.8V6l7-3Z" />
        <path d="M9 12l2 2 4-4" />
      </>
    ),
  });
}

export function CheckIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: <path d="M5 12.5l4.2 4.2L19 6.5" />,
  });
}

export function SparkIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />,
  });
}

export function ActivityIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  });
}

export function EvalCheckIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </>
    ),
  });
}

export function MenuIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <line x1="4" y1="7" x2="20" y2="7" />
        <line x1="4" y1="12" x2="20" y2="12" />
        <line x1="4" y1="17" x2="20" y2="17" />
      </>
    ),
  });
}

export function SearchIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <circle cx="11" cy="11" r="7.5" />
        <path d="m20.5 20.5-4.2-4.2" />
      </>
    ),
  });
}

export function LockIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </>
    ),
  });
}

export function MicIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <rect x="9" y="2.5" width="6" height="11" rx="3" />
        <path d="M5 10.5a7 7 0 0 0 14 0" />
        <path d="M12 17.5v4" />
        <path d="M9 21.5h6" />
      </>
    ),
  });
}

export function PaperclipIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <path d="m21.44 11.05-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.5 3.5 0 0 1 4.95 4.95l-8.49 8.49a1.5 1.5 0 0 1-2.12-2.12l7.78-7.78" />
    ),
  });
}

export function TerminalIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" y1="19" x2="20" y2="19" />
      </>
    ),
  });
}

export function GitDiffIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <circle cx="6" cy="6" r="2.5" />
        <circle cx="18" cy="18" r="2.5" />
        <path d="M6 8.5V19" />
        <path d="M18 15.5V9a3 3 0 0 0-3-3h-3" />
      </>
    ),
  });
}

export function DatabaseIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
        <path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3" />
      </>
    ),
  });
}

export function UndoIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M3 9h10a5 5 0 1 1 0 10H9" />
        <polyline points="7 5 3 9 7 13" />
      </>
    ),
  });
}

export function KeyIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <circle cx="8" cy="15" r="4" />
        <path d="m11 12 8.5-8.5" />
        <path d="m17 6 2 2" />
        <path d="m14.5 8.5 2 2" />
      </>
    ),
  });
}

export function BugIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <rect x="8" y="6" width="8" height="12" rx="4" />
        <path d="M19 10h-3M8 10H5M19 15h-3M8 15H5M10 6 8.5 3.5M14 6l1.5-2.5" />
      </>
    ),
  });
}

export function ExternalLinkIcon(props: IconProps) {
  return strokeIcon({
    ...props,
    children: (
      <>
        <path d="M15 3h6v6" />
        <path d="M10 14 21 3" />
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      </>
    ),
  });
}
