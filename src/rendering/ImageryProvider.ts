import { createWorldImageryAsync, IonWorldImageryStyle } from 'cesium'

export function createAerialImagery() {
  return createWorldImageryAsync({ style: IonWorldImageryStyle.AERIAL })
}
