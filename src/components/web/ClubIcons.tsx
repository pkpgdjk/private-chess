import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function baseProps(props: IconProps): IconProps {
  return {
    'aria-hidden': true,
    fill: 'none',
    height: 18,
    stroke: 'currentColor',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeWidth: 1.6,
    viewBox: '0 0 24 24',
    width: 18,
    ...props,
  };
}

export function KnightMarkIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M7 20h10" />
      <path d="M8 20l1.2-3.5L11.5 14c-1.8-.3-3.5.3-4.5.9L5.5 12l3-4.5 1.8-3 1.9 1.3c3 .3 5.3 2.7 5.3 6.2 0 2.6-.9 4.5-2.1 5.8L16.5 20" />
      <circle cx="10.2" cy="8.5" fill="currentColor" r="0.7" stroke="none" />
    </svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <polygon fill="currentColor" points="7 5 19 12 7 19 7 5" stroke="none" />
    </svg>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 7h10" />
      <path d="M18 7h2" />
      <circle cx="16" cy="7" r="2" />
      <path d="M4 17h4" />
      <path d="M12 17h8" />
      <circle cx="10" cy="17" r="2" />
    </svg>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12 3l1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3z" />
      <path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z" />
    </svg>
  );
}

export function TacticsIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M9 3h6l-1.5 4h2.5L10 19l1.2-6H8.5L9 3z" />
    </svg>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

export function ResetIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M21 12a9 9 0 0 0-15.4-6.4L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export function FlipIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M7 16V4m0 0L4 7m3-3l3 3" />
      <path d="M17 8v12m0 0l-3-3m3 3l3-3" />
    </svg>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function SendIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M5 12h13" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

export function WarningIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12 4L3 19h18L12 4z" />
      <path d="M12 10v4" />
      <circle cx="12" cy="16.5" fill="currentColor" r="0.7" stroke="none" />
    </svg>
  );
}

export function LogOutIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
      <path d="M10 17l5-5-5-5" />
      <path d="M15 12H3" />
    </svg>
  );
}

export function PawnTierIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="7.5" r="2.5" />
      <path d="M9 12.5h6l-1 4.5H10l-1-4.5z" />
      <path d="M7 20h10" />
    </svg>
  );
}

export function KnightTierIcon(props: IconProps) {
  return <KnightMarkIcon {...props} />;
}

export function RookTierIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M7 4v3h2V5h2v2h2V5h2v2h2V4" />
      <path d="M8 7l1 10h6l1-10" />
      <path d="M6.5 20h11" />
    </svg>
  );
}

export function QueenTierIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4.5 8l3.5 7h8l3.5-7-4 3-3.5-5-3.5 5-4-3z" />
      <path d="M7 18.5h10" />
    </svg>
  );
}
