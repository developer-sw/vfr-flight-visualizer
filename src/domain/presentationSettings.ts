export interface PresentationSettings {
  departure: boolean
  arrival: boolean
  groundAglMeters: number
  departureSeconds: number
  arrivalSeconds: number
}

export const groundHeights = [1, 2.5, 5, 10] as const
export const cueDurations = [2, 3, 5, 8, 10] as const
export const defaultPresentation: PresentationSettings = {
  departure: false, arrival: false, groundAglMeters: 2.5, departureSeconds: 5, arrivalSeconds: 5,
}

export const checkpointModes = ['all', 'major', 'focus', 'hidden'] as const
export type CheckpointMode = typeof checkpointModes[number]
export const checkpointLabels: Record<CheckpointMode, string> = {
  all: '전체 지점', major: '주요 지점만', focus: '현재·다음만', hidden: '모두 숨김',
}
