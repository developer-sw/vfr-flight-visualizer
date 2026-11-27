import { memo } from 'react'
import { R22Panel } from './R22Panel'

const leftBow = 'M248-19C156 42 99 129 65 244C25 382 31 535 96 700Q123 770 171 816'
const rightBow = 'M1453-22C1512 36 1555 129 1578 253C1603 390 1604 535 1570 660Q1548 739 1500 799'
const windscreenSeam = 'M471-14C435 122 414 254 404 380C396 478 401 568 423 648'

/** Original right-seat illustration with a clear forward window. */
export const CockpitFrame = memo(function CockpitFrame() {
  return <svg className="cockpit-frame" viewBox="0 0 1600 900" preserveAspectRatio="none"
    aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="r22-roof-fabric" x2=".19" y2="1">
        <stop stopColor="#564e45" /><stop offset=".38" stopColor="#6b6154" />
        <stop offset=".75" stopColor="#423d37" /><stop offset="1" stopColor="#222424" />
      </linearGradient>
      <linearGradient id="r22-arch" x2=".08" y2="1">
        <stop stopColor="#736e62" /><stop offset=".26" stopColor="#554f47" />
        <stop offset=".63" stopColor="#393b38" /><stop offset="1" stopColor="#1e2222" />
      </linearGradient>
      <linearGradient id="r22-dashboard" x2=".22" y2="1">
        <stop stopColor="#4f5150" /><stop offset=".27" stopColor="#303432" />
        <stop offset=".76" stopColor="#1d2221" /><stop offset="1" stopColor="#17191a" />
      </linearGradient>
      <linearGradient id="r22-cabin-lining" x2="0" y2="1">
        <stop stopColor="#5b544a" /><stop offset=".48" stopColor="#35332e" /><stop offset="1" stopColor="#232622" />
      </linearGradient>
      <linearGradient id="r22-console-side" x2="1" y2=".14">
        <stop stopColor="#4a4b45" /><stop offset=".54" stopColor="#222626" /><stop offset="1" stopColor="#16191a" />
      </linearGradient>
      <linearGradient id="r22-panel-lip" x2="0" y2="1">
        <stop stopColor="#52524c" /><stop offset=".15" stopColor="#3c3b35" />
        <stop offset=".45" stopColor="#282a29" /><stop offset="1" stopColor="#171a1a" />
      </linearGradient>
      <linearGradient id="r22-panel-surface" x2=".23" y2="1">
        <stop stopColor="#232525" /><stop offset=".6" stopColor="#303231" /><stop offset="1" stopColor="#222727" />
      </linearGradient>
      <linearGradient id="r22-bezel" x2=".28" y2="1">
        <stop stopColor="#76766e" /><stop offset=".29" stopColor="#3a3e3b" />
        <stop offset=".72" stopColor="#141718" /><stop offset="1" stopColor="#585953" />
      </linearGradient>
      <radialGradient id="r22-dial-face" cx=".45" cy=".54" r=".55">
        <stop stopColor="#262b29" /><stop offset=".73" stopColor="#1a1c1c" /><stop offset="1" stopColor="#101213" />
      </radialGradient>
      <linearGradient id="r22-dial-glass" x2=".4" y2="1">
        <stop stopColor="#b2b3a9" stopOpacity=".2" />
        <stop offset=".33" stopColor="#d2d1c4" stopOpacity=".055" />
        <stop offset=".48" stopColor="#c1c1b5" stopOpacity="0" />
        <stop offset=".85" stopColor="#101311" stopOpacity="0" />
        <stop offset="1" stopColor="#101311" stopOpacity=".45" />
      </linearGradient>
    </defs>

    {/* The windscreen panel joints follow the rounded shell and stop at the footwell. */}
    <g fill="none" strokeLinecap="round">
      <path d={leftBow} stroke="#141718" strokeWidth="29" />
      <path d={rightBow} stroke="#151819" strokeWidth="36" />
      <path d={leftBow} stroke="url(#r22-arch)" strokeWidth="20" />
      <path d={rightBow} stroke="url(#r22-arch)" strokeWidth="27" />
      <path d="M244-18C148 49 94 141 61 248C22 388 29 538 94 699Q118 763 164 810
        M1460-22C1514 29 1562 125 1585 252C1610 388 1612 536 1578 659Q1554 743 1505 800"
        stroke="#8d8779" strokeOpacity=".56" strokeWidth="2" />
      <path d="M230-4C153 51 105 143 77 247C37 384 45 528 107 695Q125 746 153 782
        M1447-21C1508 41 1546 135 1568 255C1592 391 1590 530 1558 658Q1538 731 1509 772"
        stroke="#222625" strokeWidth="3" />
      <path d={windscreenSeam} stroke="#101516" strokeWidth="15" />
      <path d={windscreenSeam} stroke="#424441" strokeWidth="9" />
      <path d="M468-14C432 121 412 254 402 379C394 479 399 568 420 646"
        stroke="#a3a092" strokeOpacity=".48" strokeWidth="1.8" />
    </g>

    <path d="M0 0H1600V124C1553 93 1506 71 1444 55C1230 2 916 17 681 25
      C425 34 193 58 0 167Z" fill="url(#r22-roof-fabric)" />
    <path d="M0 166C192 58 427 34 681 25C916 17 1230 2 1444 55C1506 71 1553 93 1600 124"
      fill="none" stroke="#202324" strokeWidth="9" />
    <path d="M0 158C184 53 449 27 681 19C930 10 1237-1 1445 48C1518 69 1551 86 1600 117"
      fill="none" stroke="#8b8375" strokeOpacity=".58" strokeWidth="1.4" />
    <path d="M118 98q53-27 106-40m1213-10q49 10 99 35" fill="none" stroke="#141719"
      strokeOpacity=".65" strokeWidth="1.3" />

    {/* Recessed magnetic-compass housing on the seam; its face carries no heading. */}
    <g transform="translate(397 340)">
      <path d="M0-17h16l5 8v23l-6 5H1l-6-6V-9Z" fill="#282b28" stroke="#15191a" strokeWidth="2" />
      <rect x="-1" y="-6" width="18" height="13" rx="2.5" fill="#171b1b" stroke="#686b62" strokeWidth=".9" />
      <path d="M2 2h12" stroke="#6c7067" strokeWidth=".65" strokeDasharray="1 2" />
      <path d="M0-12h13" stroke="#a2a196" strokeWidth="1" strokeOpacity=".53" />
    </g>

    <path d="M0 735C83 717 141 723 222 773C337 844 477 863 672 874
      C903 887 1132 863 1286 828C1437 794 1494 747 1600 720V900H0Z"
      fill="url(#r22-dashboard)" stroke="#141819" strokeWidth="5" />
    <path d="M0 755C84 735 145 747 222 795C325 859 485 881 665 890
      C910 901 1135 884 1299 848C1452 813 1502 771 1600 746V900H0Z"
      fill="url(#r22-cabin-lining)" />
    <path d="M0 748C85 729 142 739 222 786C326 851 489 875 665 884
      C907 895 1134 877 1299 841C1451 806 1502 764 1600 739"
      fill="none" stroke="#878274" strokeOpacity=".58" strokeWidth="1.6" />
    <path d="M0 737Q126 706 222 775M1286 829C1437 795 1494 748 1600 721"
      fill="none" stroke="#a5a195" strokeOpacity=".42" strokeWidth="2" />
    <path d="M20 771Q84 755 138 778M1456 817Q1516 786 1575 773" fill="none" stroke="#1c201e" strokeWidth="3.5" />

    <R22Panel />
  </svg>
})
