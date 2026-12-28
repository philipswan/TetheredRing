"""Bake the available legacy NZ sources into the standard Planet2 tile format.
Reuses the existing regional tile plan, base-tile sampling and KTX2 tile writer.
No engineering-chunk format is fed to the renderer.
  python -m tools.bake_new_zealand_assets --jobs 2
"""
import argparse, concurrent.futures, json, os
from pathlib import Path
import numpy as np
from PIL import Image
from tools import adaptive_lod as adaptive
from tools import generate_planet2_lod0_assets as g

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'assets/new_zealand'
CACHE=ROOT/'.cache/new_zealand_render'
BBOX=(165,180,-45,-30)
CROP=(172.0,179.0,-42.0,-34.0)
COLOR=ROOT/'textures/24x12/HR/earth_HR_24x12_23x8.jpg'
HEIGHT=ROOT/'textures/DisplacementMaps/24x12/HR/earth_HR_24x12_23x8.png'

def init_worker(height_size=256,height_only=False):
    global _HEIGHT_SIZE,_HEIGHT_ONLY
    _HEIGHT_SIZE=height_size;_HEIGHT_ONLY=height_only
    g.set_base_tile_source(ROOT/'assets/earth_hires',CACHE/'base_tiles'/str(os.getpid()))
    g.set_regional_source(COLOR,CACHE/'height-metres.tif',BBOX,CROP)
    # Existing writer uses point bounds. The local textures are sampled at pixel
    # centres at native resolution; align the tile source to that same grid.
    def centred(bounds,n):
        west,east,south,north=bounds
        return (165+(west-165)*(n-1)/n+7.5/n,165+(east-165)*(n-1)/n+7.5/n,
                -30+(south+30)*(n-1)/n-7.5/n,-30+(north+30)*(n-1)/n-7.5/n)
    g._REGIONAL_RGB_BBOX=centred(g._REGIONAL_RGB_BBOX,4096)
    g._REGIONAL_HM_BBOX=centred(g._REGIONAL_HM_BBOX,8192)
    g._REGIONAL_HM_LAND_ONLY=True # constant sea fill is not bathymetry

def bake_tile(tile):
    face,lod,x,y=tile
    if _HEIGHT_ONLY:
        tile_data=g.generate_tile_height(face,None,lod,x,y,_HEIGHT_SIZE,-11000,9000)
        target=OUT/'height'/face/str(lod)/str(x)/f'{y}.bin'
        if not (OUT/'color'/face/str(lod)/str(x)/f'{y}.ktx2').exists():raise RuntimeError('Height-only update requires existing colour tiles')
        tile_data.astype('<u2').tofile(target)
        return '/'.join(map(str,tile)),dict(roughness=float(np.std(tile_data.astype(np.float32)/65535)),landFraction=.3,width=_HEIGHT_SIZE,height=_HEIGHT_SIZE),True
    return g.build_tile_assets(face,lod,x,y,256,_HEIGHT_SIZE,None,None,OUT/'color',OUT/'height',-11000,9000,True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=2)
    parser.add_argument('--max-lod',type=int,default=11)
    parser.add_argument('--height-size',type=int,default=256)
    parser.add_argument('--height-only',action='store_true',help='Refresh existing u16 height tiles without re-encoding colour')
    args=parser.parse_args()
    if not args.height_only and not adaptive._toktx_available(): raise SystemExit('KTX-Software toktx is required (no PNG fallback).')
    CACHE.mkdir(parents=True,exist_ok=True)
    # Calibrated 16-bit legacy source: uniform ocean fill is code 9310.
    source=np.asarray(Image.open(HEIGHT),dtype=np.float32)
    metres=(source-9310)*(6400/65535)
    Image.fromarray(metres).save(CACHE/'height-metres.tif')
    del source,metres
    plan=sorted(t for t in adaptive.earth_region_cone(adaptive.EARTH_REGIONS['new_zealand']) if t[1]<=args.max_lod)
    progress=CACHE/'tiles.json'
    tiles=json.loads(progress.read_text()) if progress.exists() else {}
    remaining=[t for t in plan if '/'.join(map(str,t)) not in tiles or
               not (OUT/'color'/t[0]/str(t[1])/str(t[2])/f'{t[3]}.ktx2').exists() or
               tiles.get('/'.join(map(str,t)),{}).get('width')!=args.height_size or
               not (OUT/'height'/t[0]/str(t[1])/str(t[2])/f'{t[3]}.bin').exists()]
    print(f'New Zealand: {len(plan)} standard Planet2 tiles; {len(remaining)} to bake',flush=True)
    with concurrent.futures.ProcessPoolExecutor(max_workers=args.jobs,initializer=init_worker,initargs=(args.height_size,args.height_only)) as pool:
        for i,(key,meta,encoded) in enumerate(pool.map(bake_tile,remaining),1):
            if not encoded: raise RuntimeError(f'KTX2 encoding failed for {key}')
            tiles[key]=meta
            if i%25==0 or i==len(remaining):
                progress.write_text(json.dumps(tiles));print(f'{i}/{len(remaining)} tiles',flush=True)
    tiles={key:tiles[key] for key in ('/'.join(map(str,t)) for t in plan)}
    manifest=dict(maxAvailableLod=max(t[1] for t in plan),minHeight=-11000,maxHeight=9000,tiles=tiles,
        attribution='New Zealand legacy local satellite imagery and 16-bit elevation texture',
        sources=dict(color=str(COLOR.relative_to(ROOT)).replace('\\','/'),height=str(HEIGHT.relative_to(ROOT)).replace('\\','/'),
            elevationGrid=[8192,8192],imageryGrid=[4096,4096],verticalDatum='Ocean-fill calibrated (9310)',
            elevationScale=6400/65535,elevationOffset=-9310*6400/65535))
    OUT.mkdir(parents=True,exist_ok=True)
    target=OUT/'manifest.json';tmp=OUT/'manifest.json.tmp';tmp.write_text(json.dumps(manifest,indent=2))
    try:tmp.replace(target)
    except PermissionError:
        # Windows may have the live manifest open without delete-sharing.
        target.write_text(tmp.read_text());tmp.unlink()
    print(f'Wrote {OUT} ({len(tiles)} tiles).',flush=True)

if __name__=='__main__': main()
