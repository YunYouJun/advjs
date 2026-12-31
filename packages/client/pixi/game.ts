import type { AssetsBundle, AssetsManifest, UnresolvedAsset } from 'pixi.js'
import type { AdvContext } from '../types'
import { consola } from 'consola'
import { Application, Assets } from 'pixi.js'
import { SceneSystem } from './system/scene'
import { TachieSystem } from './system/tachie'
// Pixi's interpreter polyfills keep WebGL compatible with strict script CSP.
import 'pixi.js/unsafe-eval'

const gameBundleName = '@advjs/game/bundle'
let assetsReady: Promise<void> | undefined

async function registerAssets(manifest: AssetsManifest) {
  // Pixi's global loader outlives an individual game canvas. Initialize it once,
  // including when a second preview starts before the first has finished.
  assetsReady ??= Assets.init({
    // Local single-file games have an opaque origin. Avoid the blob worker probe in WebKit.
    preferences: window.location.protocol === 'file:' ? { preferWorkers: false } : undefined,
  }).catch((cause) => {
    assetsReady = undefined
    throw cause
  })
  await assetsReady
  for (const bundle of manifest.bundles) {
    if (!Assets.resolver.hasBundle(bundle.name))
      Assets.addBundle(bundle.name, bundle.assets)
  }
}

export class PixiGame {
  app: Application
  private destroyed = false
  // wait init
  SceneSystem!: SceneSystem
  TachieSystem!: TachieSystem

  assetsManifest: AssetsManifest | null = null

  constructor(public $adv: AdvContext) {
    const app = new Application()
    this.app = app
    this.$adv = $adv

    const host = window as Window & { __PIXI_APP__?: Application }
    host.__PIXI_APP__ = app
  }

  initGameAssetsBundle() {
    const assets: UnresolvedAsset[] = []
    const gameBundle: AssetsBundle = {
      name: gameBundleName,
      assets,
    }
    if (this.$adv.gameConfig.value.scenes?.length) {
      this.$adv.gameConfig.value.scenes.forEach((scene) => {
        if (scene.type === 'image') {
          const sceneAsset: UnresolvedAsset = {
            alias: scene.alias || scene.id,
            src: scene.src,
          }
          assets.push(sceneAsset)
        }
      })
    }
    return gameBundle
  }

  initAssetsManifest() {
    const manifest: AssetsManifest = {
      bundles: [],
    }
    const gameBundle = this.initGameAssetsBundle()
    manifest.bundles.push(gameBundle)
    return manifest
  }

  /**
   * 合并自定义资源清单
   * @param manifest
   */
  setAssetsManifest(manifest?: AssetsManifest) {
    const defaultManifest = this.initAssetsManifest()
    if (manifest) {
      defaultManifest.bundles.push(...manifest.bundles)
    }
    this.assetsManifest = defaultManifest
  }

  async init(canvas: HTMLCanvasElement) {
    await this.app.init({
      canvas,
      // background: '#FFFFFF',
      backgroundAlpha: 0,
      antialias: true,
      resolution: window.devicePixelRatio,
    })

    if (this.assetsManifest) {
      consola.debug('assets manifest', this.assetsManifest)
      await registerAssets(this.assetsManifest)
    }

    const preload = this.$adv.config.value.preload
    if (typeof preload === 'object') {
      if (preload.type === 'all') {
        // 加载第一张图片
        const gameBundleAssets = this.assetsManifest?.bundles.find(b => b.name === gameBundleName)?.assets
        if (Array.isArray(gameBundleAssets) && gameBundleAssets.length > 0) {
          await Assets.load({
            alias: gameBundleAssets?.[0]?.alias,
            src: gameBundleAssets?.[0]?.src,
          })
        }
        if (preload.background) {
          Assets.backgroundLoadBundle(gameBundleName)
        }
        else {
          await Assets.loadBundle(gameBundleName)
        }
      }
    }

    this.SceneSystem = new SceneSystem(this)

    this.TachieSystem = new TachieSystem(this)
    this.TachieSystem.init()
  }

  destroy() {
    if (this.destroyed)
      return
    this.destroyed = true
    const host = window as Window & { __PIXI_APP__?: Application }
    if (host.__PIXI_APP__ === this.app)
      delete host.__PIXI_APP__
    this.SceneSystem?.dispose()
    this.TachieSystem?.dispose()
    // The canvas belongs to Vue. Chapter textures may still be pinned by another layer.
    if (this.app.renderer)
      this.app.destroy({ removeView: false }, { children: true })
  }
}
