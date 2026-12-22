// The same local birds and stationery as in the library and sticker drawer.
export function SectionArt({
  section,
}: {
  section: 'Sammlungen' | 'Lesezeichen' | 'Notizen' | 'Notizen als PDF' | 'Buch erweitern'
}) {
  return (
    <svg className="sectionArt" viewBox="0 0 300 154" aria-hidden="true" focusable="false">
      <ellipse cx="153" cy="135" rx="114" ry="7" fill="#b46f89" opacity=".14" />
      {section === 'Sammlungen' ? (
        <>
          <g transform="translate(12 69) rotate(-13)" stroke="#b8778e" strokeWidth="1.3">
            <rect y="-16" width="116" height="85" rx="7" fill="#ecc3cf" />
            <path d="M5-7V-26Q5-31 10-31H45L58-16H106Q111-16 111-11V2Z" fill="#eaaec3" />
            <rect x="9" y="-13" width="101" height="73" rx="3" fill="#fffaf1" />
            <path d="M14-4H100M14 4H90" stroke="#dcbdab" />
            <rect y="11" width="116" height="58" rx="6" fill="#fad7e0" />
            <image href="/bow.png" x="30" y="17" width="56" height="43" />
          </g>
          <image href="/birds/read.webp" x="74" y="7" width="209" height="139" />
        </>
      ) : section === 'Notizen als PDF' || section === 'Buch erweitern' ? (
        <>
          <g transform="translate(49 18) rotate(-8 44 57)" stroke="#b8778e" strokeWidth="1.3">
            <rect x="-7" y="6" width="93" height="111" rx="8" fill="#ecc3cf" />
            <path d="M8 0H69L92 23V102Q92 110 84 110H8Q0 110 0 102V8Q0 0 8 0Z" fill="#fff9ee" />
            <path d="M69 0V23H92" fill="#f6dce5" />
            <path d="M16 40H76M16 51H76M16 62H64M16 73H76M16 84H58" stroke="#dcbdab" />
            <image href="/bow.png" x="-14" y="-7" width="51" height="40" />
          </g>
          <image href="/birds/read.webp" x="96" y="18" width="186" height="124" />
        </>
      ) : section === 'Lesezeichen' ? (
        <>
          <image href="/books.svg" x="18" y="18" width="187" height="136" />
          <g transform="translate(85 49) rotate(8)">
            <image href="/ribbon.svg" width="47" height="84" />
            <image href="/bow.png" x="-4" y="-11" width="58" height="44" />
          </g>
          <image href="/birds/mint.webp" x="144" y="6" width="139" height="139" />
        </>
      ) : (
        <>
          <g transform="translate(32 34) rotate(-10)" stroke="#b8778e" strokeWidth="1.2">
            <rect x="3" y="4" width="132" height="108" rx="9" fill="#e8a4b9" />
            <rect width="132" height="107" rx="8" fill="#fff9ee" />
            <path d="M26 27H111M26 39H111M26 51H111M26 63H111M26 75H111M26 87H111" stroke="#ead1c1" />
            {[12, 28, 44, 60, 76, 92].map((y) => (
              <path
                key={y}
                d={'M-4 ' + y + 'h16'}
                strokeLinecap="round"
                strokeWidth="4"
                stroke="#d99aae"
              />
            ))}
            <image href="/bow.png" x="76" y="-7" width="52" height="40" />
            <image href="/flower.svg" x="19" y="69" width="33" height="33" />
          </g>
          <image href="/birds/blue.webp" x="135" y="2" width="148" height="148" />
        </>
      )}
      <g fill="#cc8f70">
        <path d="M12 18q0 10 8 10-8 0-8 10 0-10-8-10 8 0 8-10M279 38q0 11 8 11-8 0-8 11 0-11-8-11 8 0 8-11" />
        <circle cx="266" cy="27" r="2" />
        <circle cx="25" cy="16" r="1.6" />
      </g>
    </svg>
  )
}
