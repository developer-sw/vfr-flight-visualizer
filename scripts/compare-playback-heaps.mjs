import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Property signatures survive the production bundler's constructor renaming.
// Only known property names, class labels and anonymous array indices leave this module.
const signatures = {
  Viewer: ['_cesiumWidget','_bottomContainer'],
  FlightPlaybackEngine: ['timeline','nowMs','issues'],
  PilotCamera: ['engine','renderer','groundSamples','publish'],
  CheckpointLayer: ['entities','entries'],
  EntityCollection: ['_entities','_addedEntities','_removedEntities'],
  Entity: ['_propertyNames','_definitionChanged','_position'],
  TileAvailability: ['_rootNodes','_tilingScheme'],
  AvailabilityNode: ['rectangles','extent','tilingScheme'],
  QuadtreeTile: ['_tilingScheme','_rectangle','_customData'],
  QuadtreePrimitive: ['_tileReplacementQueue','_tilesToRender'],
  GlobeSurfaceTile: ['tileBoundingRegion','waterMaskTexture','terrainData'],
  TileBoundingRegion: ['southwestCornerCartesian','northeastCornerCartesian'],
  CesiumTerrainProvider: ['_layers','_availability','_tilingScheme','_ellipsoid'],
  Imagery: ['imageryLayer','textureWebMercator','imageUrl'],
  CesiumEvent: ['_toAdd','_toRemove','_listeners'],
  ReactFiber: ['memoizedProps','memoizedState','stateNode','alternate'],
}
const candidates = new Map()
for (const [label, fields] of Object.entries(signatures)) {
  const bucket = candidates.get(fields[0]) ?? []
  bucket.push(label)
  candidates.set(fields[0],bucket)
}
const safeFields = new Set([...Object.values(signatures).flat(),'_scene','_globe','_ellipsoid','_surface',
  '_terrainProvider','_tileProvider','_tileReplacementQueue','_availability','_layers','availability',
  'availabilityTilesLoaded','_rootNodes','_sw','_se','_nw','_ne','rectangles','data','_root',
  '_defaultDataSource','_dataSourceCollection','table','elements','_imageryCache','_tileCache','_children',
  '_northeastChild','_northwestChild','_southeastChild','_southwestChild','_rectangle','_camera','_parent',
  '_viewer','_primitiveCollection','_primitives','_imageryLayerCollection','_map','_array','values','current'])
const builtin = new Set(['Map','Set','Array','Object','ArrayBuffer','Float32Array','Float64Array',
  'Uint8Array','Uint16Array','Uint32Array','Int32Array','WeakMap','WeakSet','Promise','WebGLBuffer',
  'WebGLTexture','WebGLVertexArrayObject','HTMLCanvasElement','HTMLDivElement','EventListener'])
const logicalGroups = new Set([...Object.keys(signatures),'AvailabilityRectangle'])

// Native heap labels can also contain URLs, DOM text and external data. Emit only
// type identifiers in established browser/graphics families, with no value suffix.
function nativeClass(name) {
  const raw=name.replace(/^(?:system|Blink|DOM) \/ /,'').replace(/^(?:Detached |Detached\/)/,'')
  const match=raw.match(/^(?:(?:blink|v8|cppgc|WTF|cc|gpu|base|net|network|mojom|gfx|media)::)*([A-Za-z][A-Za-z0-9_]{1,88})(?:$|[ <[(])/)
  const type=match?.[1]
  if (type && /^(?:Inspector|DevTools|Network|Resource|Performance|Fetch|Request|Response|Web|GL|Canvas|Image|SVG|HTML|CSS|DOM|V8|JS|Trace|Heap|GC|String|Atomic|Vector|Hash|Map|Array|Internal|Script|Style|Node|Event|Window|Document|Layout|Frame|Local|Remote|Execution|Cross|Worker|Message|Platform|Task|Blob|Buffer|Storage|Sk|Paint|Font|Decoded|Data|URL|Security|Cached|Shared|Encoded|Segment|Raw|Thread|Media|Tree|Member|Native|Garbage|Long|Timing|Bytes|Text|XHR|XML|Source|Animation|GP|Uniform|Transform|Intersection|Animation|Untraced|Unspecified|SPIR|Drawing|ANGLE|Object|Layer|Response)/.test(type)) return 'native:'+type
  return 'native:other'
}

export function readSnapshot(path, baseline, nativeDetails=false) {
  const {snapshot, nodes, edges, strings} = JSON.parse(readFileSync(path,'utf8'))
  const meta = snapshot.meta
  const fields = meta.node_fields, edgeFields = meta.edge_fields
  const width = fields.length, ew = edgeFields.length
  const nameOffset = fields.indexOf('name'), typeOffset = fields.indexOf('type')
  const idOffset = fields.indexOf('id'), sizeOffset = fields.indexOf('self_size')
  const countOffset = fields.indexOf('edge_count')
  const et = edgeFields.indexOf('type'), en = edgeFields.indexOf('name_or_index'), to = edgeFields.indexOf('to_node')
  const types = meta.node_types[typeOffset], edgeTypes = meta.edge_types[et]
  const n = nodes.length / width
  const starts = new Uint32Array(n+1)
  const labels = new Array(n)
  const nativeNames=new Map()
  const prototypes = new Map()
  const prototypeOf = new Int32Array(n).fill(-1)
  const rectangleArrays = []
  let viewer = -1
  for (let i=0; i<n; i++) {
    const off = i*width
    starts[i+1] = starts[i]+nodes[off+countOffset]*ew
    const type = types[nodes[off+typeOffset]], name = strings[nodes[off+nameOffset]]
    labels[i] = builtin.has(name) && ['object','native'].includes(type) ? name : type
    if (nativeDetails && type==='native') {
      if (!nativeNames.has(name)) nativeNames.set(name,nativeClass(name))
      labels[i]=nativeNames.get(name)
    }
    if (type!=='object') continue
    const own = new Set()
    const possible = []
    let rectangles
    for (let e=starts[i]; e<starts[i+1]; e+=ew) {
      if (edgeTypes[edges[e+et]]!=='property') continue
      const key = strings[edges[e+en]]
      if (key==='__proto__') prototypeOf[i]=edges[e+to]/width
      if (safeFields.has(key)) own.add(key)
      if (candidates.has(key)) possible.push(...candidates.get(key))
      if (key==='rectangles') rectangles=edges[e+to]/width
    }
    for (const label of possible) {
      if (!signatures[label].every(field=>own.has(field))) continue
      labels[i]=label
      if (prototypeOf[i]>=0 && !builtin.has(name)) prototypes.set(prototypeOf[i],label)
      if (label==='Viewer') viewer=i
      if (label==='AvailabilityNode') rectangleArrays.push(rectangles)
      break
    }
  }
  for (let i=0;i<n;i++) {
    if (labels[i]==='object' && prototypes.has(prototypeOf[i])) labels[i]=prototypes.get(prototypeOf[i])
  }
  assert.notEqual(viewer,-1,'No live production Viewer identified in this snapshot')
  // Numeric properties can be unboxed in V8. Identify these records by their owning array.
  for (const a of rectangleArrays) {
    for (let e=starts[a]; e<starts[a+1]; e+=ew) {
      const dst=edges[e+to]/width
      if (edgeTypes[edges[e+et]]==='element' && types[nodes[dst*width+typeOffset]]==='object') labels[dst]='AvailabilityRectangle'
    }
  }
  const groups=new Map(), ids=new Set(), examples=new Map()
  for (let i=0;i<n;i++) {
    const id=nodes[i*width+idOffset], group=labels[i]
    const value=groups.get(group)??{count:0,bytes:0,new:0,survived:0}
    value.count++
    value.bytes+=nodes[i*width+sizeOffset]
    if (baseline) {
      if (baseline.ids.has(id)) value.survived++
      else value.new++
    }
    groups.set(group,value)
    ids.add(id)
  }
  if (baseline) {
    // Breadth-first search from the actual Viewer, using own strong fields and collection storage.
    // A path proves reachability from this Viewer, not exclusive ownership/dominance.
    const parent=new Int32Array(n).fill(-1), via=new Int32Array(n)
    const queue=new Uint32Array(n)
    parent[viewer]=viewer
    queue[0]=viewer
    let tail=1
    for (let head=0;head<tail;head++) {
      const i=queue[head]
      for (let e=starts[i];e<starts[i+1];e+=ew) {
        const kind=edgeTypes[edges[e+et]], key=strings[edges[e+en]]
        if (kind!=='element' && !(kind==='property' && key!=='__proto__') &&
          !(kind==='internal' && (key==='table'||key==='elements') && labels[i]!=='WeakMap' && labels[i]!=='WeakSet')) continue
        const dest=edges[e+to]/width
        if (parent[dest]!==-1) continue
        parent[dest]=i
        via[dest]=e
        queue[tail++]=dest
        const group=labels[dest]
        if (examples.has(group) || !logicalGroups.has(group) || baseline.ids.has(nodes[dest*width+idOffset])) continue
        const path=[]
        for (let v=dest;v!==viewer;v=parent[v]) {
          const edge=via[v], name=strings[edges[edge+en]]
          const field=edgeTypes[edges[edge+et]]==='element'?'[]':safeFields.has(name)?name:'(field)'
          path.push(field)
        }
        examples.set(group,['Viewer',...path.reverse(),group])
      }
    }
  }
  const nativePaths={}
  if (baseline && nativeDetails) {
    const growing=[...groups.entries()].filter(([label])=>label.startsWith('native:'))
      .sort(([a,av],[b,bv])=>(bv.bytes-(baseline.groups.get(b)?.bytes??0))-(av.bytes-(baseline.groups.get(a)?.bytes??0)))
      .slice(0,12).filter(([label,v])=>v.bytes>(baseline.groups.get(label)?.bytes??0))
    const wanted=new Set(growing.map(([label])=>label))
    const parent=new Int32Array(n).fill(-1),queue=new Uint32Array(n)
    parent[0]=0
    let tail=1
    for (let head=0;head<tail && wanted.size;head++) {
      const i=queue[head]
      for (let e=starts[i];e<starts[i+1];e+=ew) {
        const kind=edgeTypes[edges[e+et]], dest=edges[e+to]/width
        if (parent[dest]!==-1 || kind==='weak') continue
        const name=strings[edges[e+en]]
        if (kind==='internal' && (labels[i]==='WeakMap'||labels[i]==='WeakSet'||name?.includes('part of key'))) continue
        queue[tail++]=dest
        parent[dest]=i
        if (!wanted.has(labels[dest]) || baseline.ids.has(nodes[dest*width+idOffset])) continue
        const path=[]
        for(let v=dest;v!==0;v=parent[v]) path.push(labels[v])
        nativePaths[labels[dest]]=['snapshot root',...path.reverse()]
        wanted.delete(labels[dest])
      }
    }
  }
  return {viewerId:String(nodes[viewer*width+idOffset]),groups,ids,examples,nativePaths}
}

export function compareGraphs(first,last) {
  const classes = [...new Set([...first.groups.keys(),...last.groups.keys()])].map(className=>{
    const a=first.groups.get(className), b=last.groups.get(className)
    return {className,firstCount:a?.count??0,lastCount:b?.count??0,deltaCount:(b?.count??0)-(a?.count??0),
      deltaSelfBytes:(b?.bytes??0)-(a?.bytes??0), survivingIds:b?.survived??0,newIds:b?.new??0}
  })
  return {sameViewer:first.viewerId===last.viewerId, applicationAndCesium:classes.filter(row=>logicalGroups.has(row.className)),
    largestGrowth:classes.sort((a,b)=>b.deltaSelfBytes-a.deltaSelfBytes).slice(0,15),
    strongPathsToNewObjects:Object.fromEntries(last.examples),
    nativeGrowth:classes.filter(row=>row.className.startsWith('native:')).slice(0,16),
    sampledNativeRootPaths:last.nativePaths}
}

// Runs at an idle arrival in the page. Return scalar aggregates, never SDK objects or coordinates.
function inspectViewer() {
  const terrain=this.terrainProvider
  const trees=[]
  function scan(label, tree) {
    if (!tree) return
    let nodes=0,entries=0,distinct=0,repeatedObjectEntries=0
    const pending=[...tree._rootNodes]
    while (pending.length) {
      const node=pending.pop()
      nodes++
      const keys=new Set()
      for (const r of node.rectangles) keys.add([r.level,r.west,r.south,r.east,r.north].join(','))
      entries+=node.rectangles.length
      distinct+=keys.size
      repeatedObjectEntries+=node.rectangles.length-new Set(node.rectangles).size
      for (const child of [node._nw,node._ne,node._sw,node._se]) if (child) pending.push(child)
    }
    trees.push({label,nodes,entries,distinctPerNode:distinct,duplicateEntries:entries-distinct,repeatedObjectEntries})
  }
  scan('provider',terrain.availability)
  for (const [i,layer] of terrain._layers.entries()) {
    scan('layer-'+i,layer.availability)
    scan('loaded-'+i,layer.availabilityTilesLoaded)
  }
  return {entities:this.entities.values.length,dataSources:this.dataSources.length,primitives:this.scene.primitives.length,
    terrainCacheSetting:this.scene.globe.tileCacheSize,terrainReplacementQueue:this.scene.globe._surface?._tileReplacementQueue?.count,
    preUpdateListeners:this.scene.preUpdate.numberOfListeners,postRenderListeners:this.scene.postRender.numberOfListeners,trees}
}

export async function readViewerCounts(cdp,viewerId) {
  const group='retention-observation'
  try {
    const {result}=await cdp.send('HeapProfiler.getObjectByHeapObjectId',{objectId:viewerId,objectGroup:group})
    const response=await cdp.send('Runtime.callFunctionOn',{objectId:result.objectId,
      functionDeclaration:inspectViewer.toString(),returnByValue:true,silent:true})
    assert.ok(!response.exceptionDetails && response.result.value,'Unexpected Viewer or terrain provider shape')
    return response.result.value
  } finally { await cdp.send('Runtime.releaseObjectGroup',{objectGroup:group}) }
}
