import { memo } from 'react'

const instrumentCenters = [
  [485, 726], [525, 724], [565, 723],
  [484, 762], [525, 761], [567, 760],
]

/** Decorative R22-inspired cabin, viewed from the right seat. */
export const CockpitFrame = memo(function CockpitFrame() {
  return <svg className="cockpit-frame" viewBox="0 0 1600 900" preserveAspectRatio="none"
    aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="r22-headliner" x2="0" y2="1">
        <stop stopColor="#39342e" /><stop offset=".59" stopColor="#50483d" /><stop offset="1" stopColor="#201f1e" />
      </linearGradient>
      <linearGradient id="r22-post-left">
        <stop stopColor="#121719" /><stop offset=".5" stopColor="#343a3a" /><stop offset=".78" stopColor="#222728" />
        <stop offset="1" stopColor="#101518" />
      </linearGradient>
      <linearGradient id="r22-post-right" x1="1" x2="0">
        <stop stopColor="#111619" /><stop offset=".38" stopColor="#55524c" /><stop offset=".69" stopColor="#2d302f" />
        <stop offset="1" stopColor="#101518" />
      </linearGradient>
      <linearGradient id="r22-sill" x2="0" y2="1">
        <stop stopColor="#46433d" /><stop offset=".35" stopColor="#272a2a" /><stop offset="1" stopColor="#111618" />
      </linearGradient>
      <linearGradient id="r22-panel-hood" x2=".28" y2="1">
        <stop stopColor="#4c5050" /><stop offset=".31" stopColor="#282c2d" /><stop offset="1" stopColor="#13191b" />
      </linearGradient>
      <linearGradient id="r22-panel-face" x2="0" y2="1">
        <stop stopColor="#292d2d" /><stop offset=".45" stopColor="#232729" /><stop offset="1" stopColor="#171d20" />
      </linearGradient>
    </defs>

    <path d="M0 0H1600V120C1516 77 1405 45 1241 33C1116 24 1038 23 936 24
      C590 26 355 54 182 117C100 149 44 191 0 231Z" fill="url(#r22-headliner)" />
    <path d="M0 231C45 188 100 148 182 117C355 54 590 26 936 24
      C1038 23 1116 24 1241 33C1405 45 1516 77 1600 120"
      fill="none" stroke="#171b1d" strokeWidth="14" />
    <path d="M0 218C107 117 295 62 495 39M1103 17C1338 17 1501 59 1600 108"
      fill="none" stroke="#877d6c" strokeOpacity=".58" strokeWidth="2" />

    <path d="M127 129Q145 116 177 109C145 238 149 375 177 516
      Q203 655 270 777L231 799C170 682 135 547 117 405C103 298 105 201 127 129Z"
      fill="url(#r22-post-left)" />
    <path d="M1457 68Q1480 68 1517 83C1553 189 1552 335 1529 472
      C1510 582 1475 693 1433 781L1376 797C1426 694 1467 573 1490 460
      C1514 336 1513 174 1457 68Z" fill="url(#r22-post-right)" />
    <g fill="none" strokeLinecap="round">
      <path d="M171 120C145 241 151 375 180 517Q208 668 267 775
        M1464 76C1515 176 1516 334 1493 460C1470 579 1428 698 1384 786"
        stroke="#111719" strokeWidth="7" />
      <path d="M145 130C120 243 128 408 153 538Q181 682 246 790
        M1493 86C1541 193 1535 334 1512 470C1490 589 1447 711 1409 780"
        stroke="#a0937e" strokeOpacity=".46" strokeWidth="2" />
    </g>

    <path d="M0 772C105 749 202 754 285 800C344 834 390 855 471 866
      C720 895 1040 889 1214 842C1374 799 1426 755 1600 734V900H0Z" fill="url(#r22-sill)" />
    <path d="M0 775C105 753 204 758 284 804C343 838 390 859 471 869
      C720 898 1040 892 1214 845C1374 802 1426 758 1600 737"
      fill="none" stroke="#171b1c" strokeWidth="8" />
    <path d="M0 786C117 764 202 772 275 813C339 850 394 870 473 880
      M1218 856C1373 816 1439 770 1600 747"
      fill="none" stroke="#80796a" strokeOpacity=".51" strokeWidth="2" />

    <g data-instrument-panel="">
      <path d="M453 717Q461 694 487 692L562 688Q592 687 602 716L616 784
        Q618 798 596 808L569 976H452L455 809Q438 806 438 791Z"
        fill="url(#r22-panel-hood)" stroke="#121719" strokeWidth="4" />
      <path d="M465 722Q469 707 487 706L563 702Q583 702 589 721L602 782
        Q605 793 591 796L462 803Q451 803 452 791Z" fill="url(#r22-panel-face)" stroke="#0e1416" strokeWidth="3" />
      <path d="M468 703Q478 695 490 695L557 691Q574 690 585 698M457 810L591 804"
        fill="none" stroke="#878984" strokeOpacity=".58" strokeWidth="2" strokeLinecap="round" />
      {instrumentCenters.map(([cx, cy]) => <g key={cx + ':' + cy}>
        <circle cx={cx} cy={cy} r="14" fill="#0f1517" stroke="#626563" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r="10.5" fill="#22292b" stroke="#080e11" strokeWidth="2" />
      </g>)}
      <path d="M476 822L572 817L568 843L477 848Z" fill="#151a1c" stroke="#353c3c" strokeWidth="2" />
      <path d="M485 830L555 826" stroke="#424b4b" strokeWidth="2" strokeLinecap="round" />
    </g>
  </svg>
})
