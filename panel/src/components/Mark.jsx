// The panel's mark also appears as the browser tab's icon.
const BASE = import.meta.env.BASE_URL;

export function Mark({ size = 30 }) {
  return (
    <span className="mark" style={{ width: size, height: size }} aria-hidden="true">
      <img src={`${BASE}icon-192.png`} width={size} height={size} alt="" decoding="async" />
    </span>
  );
}
