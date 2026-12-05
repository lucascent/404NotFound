// Line icons on a 24-unit grid, drawn with the current text colour.
const Svg = ({ size = 20, children, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
    {children}
  </svg>
);

export const IconUser = p => <Svg {...p}><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" /></Svg>;
export const IconLock = p => <Svg {...p}><rect x="5" y="10.5" width="14" height="10" rx="3" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></Svg>;
export const IconEye = p => <Svg {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></Svg>;
export const IconEyeOff = p => <Svg {...p}><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.3 6.8C3.9 8.5 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.4-1.2" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3.5 3.5l17 17" /></Svg>;
export const IconArrow = p => <Svg {...p}><path d="M5 12h13.5M13 6.5 18.5 12 13 17.5" /></Svg>;
export const IconAlert = p => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></Svg>;
export const IconCaps = p => <Svg {...p}><path d="M12 4.5 4.5 12H9v4h6v-4h4.5L12 4.5ZM9 19.5h6" /></Svg>;
export const IconCheck = p => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;
export const IconSignOut = p => <Svg {...p}><path d="M14 4.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h7M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" /></Svg>;
export const IconSun = p => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></Svg>;
export const IconMoon = p => <Svg {...p}><path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z" /></Svg>;

// The panel's pages.
// Sidebar group headings.
export const IconSearch = p => <Svg {...p}><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.4 15.4 4.6 4.6" /></Svg>;
export const IconSidebar = p => <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9.5 4.5v15M6 8.5h1.2M6 11.5h1.2" /></Svg>;
export const IconSliders = p => <Svg {...p}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></Svg>;
export const IconPulse = p => <Svg {...p}><path d="M3 12h3.8l2.4-6 4.6 12 2.4-6H21" /></Svg>;
export const IconGauge = p => <Svg {...p}><path d="M4.2 17.5a8.5 8.5 0 1 1 15.6 0" /><path d="m12 13 3.5-4" /><circle cx="12" cy="13.5" r="1.4" /></Svg>;
export const IconDevices = p => <Svg {...p}><rect x="3" y="5" width="13" height="9.5" rx="2" /><path d="M7 18.5h5M9.5 14.5v4" /><rect x="15.5" y="9" width="5.5" height="10.5" rx="1.6" /></Svg>;
export const IconGlobe = p => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5s1.1-6.1 3.5-8.5Z" /></Svg>;
export const IconHome = p => <Svg {...p}><path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5Z" /><path d="M9.5 20.5v-5.5h5v5.5" /></Svg>;
export const IconWifi = p => <Svg {...p}><path d="M2.8 9.2a13 13 0 0 1 18.4 0M5.9 12.5a8.6 8.6 0 0 1 12.2 0M9 15.7a4.2 4.2 0 0 1 6 0" /><circle cx="12" cy="18.8" r="1.1" fill="currentColor" stroke="none" /></Svg>;
export const IconGear = p => <Svg {...p}><path d="M9.93 5.31 10.26 2.97h3.48l.33 2.34 1.2.5 1.89-1.43 2.46 2.46-1.43 1.89.5 1.2 2.34.33v3.48l-2.34.33-.5 1.2 1.43 1.89-2.46 2.46-1.89-1.43-1.2.5-.33 2.34h-3.48l-.33-2.34-1.2-.5-1.89 1.43-2.46-2.46 1.43-1.89-.5-1.2-2.34-.33v-3.48l2.34-.33.5-1.2-1.43-1.89 2.46-2.46 1.89 1.43Z" /><circle cx="12" cy="12" r="3" /></Svg>;
export const IconLog = p => <Svg {...p}><path d="M6.5 3.5h8l4 4v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><path d="M14.5 3.5v4h4M8.5 12h7M8.5 15.5h7M8.5 8.5h3" /></Svg>;
export const IconMenu = p => <Svg {...p}><path d="M4 7h16M4 12h16M4 17h10" /></Svg>;
export const IconClose = p => <Svg {...p}><path d="m6.5 6.5 11 11M17.5 6.5l-11 11" /></Svg>;
export const IconRefresh = p => <Svg {...p}><path d="M19.5 5v4.5H15" /><path d="M19 9.5a7.5 7.5 0 1 0 .4 5" /></Svg>;
export const IconChevron = p => <Svg {...p}><path d="m9 6 6 6-6 6" /></Svg>;
export const IconUp = p => <Svg {...p}><path d="M12 19V5.5M6.5 11 12 5.5 17.5 11" /></Svg>;
export const IconDown = p => <Svg {...p}><path d="M12 5v13.5M6.5 13 12 18.5 17.5 13" /></Svg>;
// To either end of a list: the arrow runs into a bar.
export const IconToTop = p => <Svg {...p}><path d="M6 4.5h12M12 20V9M7 13.5l5-5 5 5" /></Svg>;
export const IconToBottom = p => <Svg {...p}><path d="M6 19.5h12M12 4v11M7 10.5l5 5 5-5" /></Svg>;
export const IconCpu = p => <Svg {...p}><rect x="6" y="6" width="12" height="12" rx="2.5" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" /></Svg>;
export const IconClock = p => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 1.8" /></Svg>;
export const IconHistory = p => <Svg {...p}><path d="M4.5 5v4.5H9" /><path d="M5 9.5a7.5 7.5 0 1 1-.4 5" /><path d="M12 8v4l2.6 1.6" /></Svg>;
export const IconRoute = p => <Svg {...p}><circle cx="6" cy="18" r="2.2" /><circle cx="18" cy="6" r="2.2" /><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8" /></Svg>;
export const IconShield = p => <Svg {...p}><path d="M12 21s7.5-3.6 7.5-9.6V5.6L12 3 4.5 5.6v5.8C4.5 17.4 12 21 12 21Z" /><path d="m9 12 2.2 2.2L15.5 10" /></Svg>;
export const IconList = p => <Svg {...p}><path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" /></Svg>;
export const IconChart = p => <Svg {...p}><path d="M4 19.5h16" /><path d="m5 15 4-5 3.5 3 5.5-7" /></Svg>;
export const IconRadar = p => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12 18 6" /></Svg>;
export const IconPlug = p => <Svg {...p}><rect x="3.5" y="13" width="17" height="6.5" rx="2" /><path d="M7 16.2h.01M10.5 16.2h.01M14 16.2h.01M12 13V8.5M8.5 8.5h7M10 8.5V4.5M14 8.5V4.5" /></Svg>;
export const IconSplit = p => <Svg {...p}><path d="M4 12h5l5-6.5h6M9 12l5 6.5h6M17 3l3 2.5L17 8M17 16l3 2.5-3 2.5" /></Svg>;
export const IconServer = p => <Svg {...p}><rect x="4" y="4" width="16" height="7" rx="2" /><rect x="4" y="13" width="16" height="7" rx="2" /><path d="M7.5 7.5h.01M7.5 16.5h.01" /></Svg>;
export const IconAt = p => <Svg {...p}><circle cx="12" cy="12" r="3.5" /><path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7" /></Svg>;
export const IconTerminal = p => <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4" /></Svg>;
export const IconKey = p => <Svg {...p}><circle cx="8" cy="15" r="4" /><path d="m11 12 8.5-8.5M16.5 6l2.5 2.5M14.5 8l2 2" /></Svg>;
export const IconBox = p => <Svg {...p}><path d="m12 3.5 8 4v9l-8 4-8-4v-9l8-4Z" /><path d="m4 7.5 8 4 8-4M12 11.5v9" /></Svg>;
export const IconPlay = p => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="m10 8.5 5 3.5-5 3.5v-7Z" /></Svg>;
export const IconCalendar = p => <Svg {...p}><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M8.5 3v4M15.5 3v4" /></Svg>;
export const IconDisk = p => <Svg {...p}><rect x="3.5" y="6" width="17" height="12" rx="2.5" /><path d="M3.5 13.5h17M16.5 16h.01" /></Svg>;
export const IconBulb = p => <Svg {...p}><path d="M9 17.5h6M10 20.5h4M12 3.5a5.5 5.5 0 0 0-3.3 9.9c.5.4.8 1 .8 1.6v.5h5V15c0-.6.3-1.2.8-1.6A5.5 5.5 0 0 0 12 3.5Z" /></Svg>;
export const IconDownload = p => <Svg {...p}><path d="M12 4.5v11M7.5 11l4.5 4.5 4.5-4.5M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/></Svg>;
export const IconUpload = p => <Svg {...p}><path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9" /><path d="M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" /></Svg>;
export const IconPower = p => <Svg {...p}><path d="M12 3.5v8M7 6.2a7.5 7.5 0 1 0 10 0" /></Svg>;

export const IconPlus = p => <Svg {...p}><path d="M5 12h14M12 5v14"/></Svg>;
export const IconPen = p => <Svg {...p}><path d="m5 15-1 5 5-1L20 8l-4-4ZM13 7l4 4"/></Svg>;
export const IconTrash = p => <Svg {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/></Svg>;
export const IconGrip = p => <Svg {...p}>{[7,12,17].map(y => <g key={y}><path d={'M9 '+y+'h.1M15 '+y+'h.1'}/></g>)}</Svg>;
export const IconMore = p => <Svg {...p}><path d="M5 12h.2M12 12h.2M19 12h.2"/></Svg>;
// The overview's hardware tiles: a thermometer (温度), cellular bars (蜂窝网络), a bolt (快捷操作).
export const IconThermo = p => <Svg {...p}><path d="M10 13.6V5.5a2 2 0 0 1 4 0v8.1a4 4 0 1 1-4 0Z" /><path d="M12 10v6" /><circle cx="12" cy="17" r="1.2" fill="currentColor" stroke="none" /></Svg>;
export const IconSignal = p => <Svg {...p}><path d="M5 19.5v-3M9.7 19.5v-6M14.3 19.5v-9M19 19.5v-12" /></Svg>;
export const IconBolt = p => <Svg {...p}><path d="M13 3.5 5.5 13.5H11l-1 7 7.5-10H12l1-7Z" /></Svg>;
// File browser: kinds of entry, and its three views.
const Sheet = () => <><path d="M6.5 3.5h7l5 5v10a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><path d="M13.5 3.5v5h5" /></>;
export const IconFolder = p => <Svg {...p}><path d="M3.5 7.5a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.5.7l1.4 1.8h6.3a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" /><path d="M3.5 10.5h17" /></Svg>;
export const IconFile = p => <Svg {...p}><Sheet /></Svg>;
export const IconFileText = p => <Svg {...p}><Sheet /><path d="M8.5 13h7M8.5 16.5h5" /></Svg>;
export const IconFileCode = p => <Svg {...p}><Sheet /><path d="m10 12.5-2 2 2 2M14 12.5l2 2-2 2" /></Svg>;
export const IconFileZip = p => <Svg {...p}><Sheet /><path d="M10.5 3.5v1.6M10.5 7.2v1.6M10.5 10.9v1.6" /><rect x="9.2" y="13.6" width="2.6" height="3.4" rx=".8" /></Svg>;
export const IconImage = p => <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="9.5" r="1.6" /><path d="m4 17.5 5-4.5 4 3.5 2.5-2 4.5 3.5" /></Svg>;
export const IconLink = p => <Svg {...p}><path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1" /><path d="M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" /></Svg>;
export const IconRows = p => <Svg {...p}><path d="M4 6.5h16M4 12h16M4 17.5h16" /></Svg>;
export const IconColumns = p => <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.2 4.5v15M14.8 4.5v15" /></Svg>;
export const IconGrid = p => <Svg {...p}><rect x="4" y="4" width="6.5" height="6.5" rx="1.8" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" /></Svg>;
export const IconCopy = p => <Svg {...p}><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></Svg>;
