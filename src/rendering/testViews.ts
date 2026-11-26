export const testSites = [
  { id: 'taean', name: '태안비행장', latitude: 36.594474, longitude: 126.295798 },
  { id: 'geumsan', name: '금산 부리초', latitude: 36.061814, longitude: 127.555361 },
] as const

export type TestSite = (typeof testSites)[number]

export const testHeights = [
  { id: 'ground', name: '지상', meters: 2.5 },
  { id: 'low', name: '저고도', meters: 152.4 },
] as const

export type TestHeight = (typeof testHeights)[number]
