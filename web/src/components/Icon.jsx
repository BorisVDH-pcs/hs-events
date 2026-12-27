const ICONS = {
  events: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  configure: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  track: <path d="M5 20v-9M12 20V4M19 20v-7" />,
  clan: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-4 3-6 6.5-6s5.9 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.7 3.5 5.5" /></>,
  home: <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  todo: <path d="M4 6.5l1.5 1.5L8 5M4 17l1.5 1.5L8 15.5M12 6.5h8M12 17h8" />,
  board: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16" /></>,
  standings: <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 5H4.5c0 3 1.5 4.5 3.7 4.5M16 5h3.5c0 3-1.5 4.5-3.7 4.5M12 13v4M8.5 20h7M9.5 20c0-2 1-3 2.5-3s2.5 1 2.5 3" />,
  activity: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  play: <path d="M7 5l12 7-12 7z" />,
  join: <><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></>,
  done: <><circle cx="12" cy="12" r="8.5" /><path d="M8.3 12.3l2.5 2.5 5-5.3" /></>,
  place: <><path d="M12 21c4.2-4.4 6.5-7.8 6.5-11a6.5 6.5 0 0 0-13 0c0 3.2 2.3 6.6 6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  finish: <path d="M6 21V4M6 4.5h11.5l-2.5 4 2.5 4H6" />,
  history: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  help: <><circle cx="12" cy="12" r="8.5" /><path d="M9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1.9-1.1 1.8M12 16.5v.1" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4.5 3.7-7 8-7s7.2 2.5 8 7" /></>,
  announce: <><path d="M4 10v4h3l7 4V6l-7 4z" /><path d="M17.5 9a4 4 0 0 1 0 6" /></>,
  alert: <path d="M12 4l9 16H3zM12 10v4.5M12 17v.1" />,
  award: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />,
};

/** The site's line icons, in the colour of the text beside them. */
export default function Icon({ name, size = 24 }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

/** The words of a section heading, with its icon. Goes inside the h2 or h3. */
export function SectionTitle({ icon, children }) {
  return <span className="section-title"><Icon name={icon} size={20} />{children}</span>;
}
