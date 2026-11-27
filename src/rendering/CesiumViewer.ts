import { Cartesian3, Color, ConstantPositionProperty, HeightReference } from 'cesium'
import type { TerrainProvider } from 'cesium'
import { createMapViewer, type MapUpdates } from './MapViewer'
import { getGroundHeight } from './TerrainService'
import type { TestHeight, TestSite } from './testViews'

export type { LayerId, LayerStatus, SceneMetrics } from './mapStatus'
export type ViewStatus = 'overview' | 'sampling' | 'moving' | 'ready' | 'error'

interface SceneUpdates extends Pick<MapUpdates, 'layer' | 'metrics'> {
  view: (status: ViewStatus) => void
}

export function createCesiumScene(
  container: HTMLElement,
  token: string,
  initialSite: TestSite,
  initialHeight: TestHeight,
  updates: SceneUpdates,
) {
  const map = createMapViewer(container, token, {
    ...updates,
    renderError: () => updates.view('error'),
    terrainReady(provider) {
      terrain = provider
      void applyView()
    },
  })
  const { viewer } = map
  const { camera } = viewer
  const marker = viewer.entities.add({
    point: {
      color: Color.fromCssColorString('#8febd2'),
      outlineColor: Color.fromCssColorString('#153239'),
      outlineWidth: 3,
      pixelSize: 12,
      heightReference: HeightReference.CLAMP_TO_GROUND,
    },
  })

  let disposed = false
  let terrain: TerrainProvider | undefined
  let site = initialSite
  let height = initialHeight
  let viewRevision = 0
  let cameraSite: TestSite | undefined
  function showOverview() {
    marker.position = new ConstantPositionProperty(Cartesian3.fromDegrees(site.longitude, site.latitude))
    marker.show = true
    camera.setView({
      destination: Cartesian3.fromDegrees(site.longitude, site.latitude, 65_000),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    })
    cameraSite = undefined
  }

  async function applyView() {
    const revision = ++viewRevision
    camera.cancelFlight()
    if (cameraSite !== site) showOverview()
    if (!terrain) {
      updates.view('overview')
      return
    }
    updates.view('sampling')
    try {
      const ground = await getGroundHeight(terrain, site.latitude, site.longitude)
      if (disposed || revision !== viewRevision) return

      const orientation = { heading: 0, pitch: 0, roll: 0 }
      const destination = Cartesian3.fromDegrees(site.longitude, site.latitude, ground + height.meters)
      marker.show = false

      if (cameraSite === site) {
        updates.view('moving')
        camera.flyTo({
          destination,
          orientation,
          duration: 1.8,
          complete: () => {
            if (!disposed && revision === viewRevision) updates.view('ready')
          },
        })
        return
      }
      camera.setView({ destination, orientation })
      cameraSite = site
      updates.view('ready')
    } catch {
      if (disposed || revision !== viewRevision) return
      showOverview()
      updates.view('error')
    }
  }

  showOverview()
  return {
    setTestView(nextSite: TestSite, nextHeight: TestHeight) {
      site = nextSite
      height = nextHeight
      void applyView()
    },
    destroy() {
      disposed = true
      map.destroy()
    },
  }
}
