import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createAdvAssetCatalog } from '@advjs/core'
import { civilization, starMap } from '@advjs/plugin-interactions'
import { defineAdvConfig } from 'advjs'
import artManifest from './adv/assets.json'
import gameSettings from './adv/settings/game.json'

const productionProfile = artManifest.profiles.production
const requestedAssetBaseUrl = process.env.ADV_HAMSTER_ASSET_BASE_URL || productionProfile.baseUrl
const localReleaseRoot = fileURLToPath(new URL('../../temp/hamster-art/release-current/', import.meta.url))
const assetBaseUrl = requestedAssetBaseUrl === 'local'
  ? `/@fs/${localReleaseRoot}`
  : requestedAssetBaseUrl
const assetCatalog = createAdvAssetCatalog(artManifest)

function objectUrl(objectKey: string) {
  if (assetBaseUrl.startsWith('/'))
    return `${assetBaseUrl.replace(/\/$/, '')}/${objectKey}`

  return new URL(objectKey, assetBaseUrl).href
}

function assetUrl(id: string) {
  const asset = assetCatalog.get(id)
  if (!asset?.objectKey)
    throw new Error(`[hamster] Missing art manifest entry: ${id}`)

  return objectUrl(asset.objectKey)
}

const characterSpecs = [
  { id: 'observer', name: '观测者', aliases: ['我', '神小姐', '女神大人', '太阳女神'] },
  { id: 'reader', name: '读书人', aliases: ['他', '助手君', '助手先生'] },
  { id: 'pet-hamster', name: '小仓鼠', aliases: ['仓鼠', '宠物仓鼠', '最初的祖先'] },
  { id: 'ba', name: '巴', aliases: ['巴先生'] },
  { id: 'explorer-king', name: '探索王', aliases: [] },
  { id: 'hamster-commander', name: '仓鼠军官', aliases: ['舰队指挥官'] },
]

const characters = characterSpecs.map((character) => {
  const assets = assetCatalog.list({ kind: 'character' }).filter(asset => (
    asset.characterId === character.id
  ))
  const defaultAsset = assets.find(asset => asset.expression === 'default')
  if (!defaultAsset)
    throw new Error(`[hamster] Missing default tachie: ${character.id}`)

  return {
    ...character,
    avatar: assetUrl(defaultAsset.id),
    tachies: Object.fromEntries(assets.map((asset) => {
      const animation = assetCatalog.list({ kind: 'animation' }).find(item => (
        item.characterId === character.id
        && item.state === asset.expression
      ))
      return [
        asset.expression,
        animation
          ? {
              src: assetUrl(animation.id),
              sprite: {
                frameWidth: animation.frameWidth,
                frameHeight: animation.frameHeight,
                frames: animation.frames,
                fps: animation.fps,
                loop: animation.loop,
              },
            }
          : { src: assetUrl(asset.id), class: `hamster-cast--${character.id}` },
      ]
    })),
  }
})

const scenes = assetCatalog.list({ kind: 'background' })
  .map(asset => ({
    id: asset.id.replace('background/', ''),
    type: 'image' as const,
    src: assetUrl(asset.id),
  }))

const cover = assetUrl('illustration/cover')
// These are optional DOM illustrations. Keep them out of the Pixi scene
// bundle so a missing cutaway cannot interrupt scene preloading.
const cutaways = Object.fromEntries(assetCatalog.list({ kind: 'illustration' })
  .filter(asset => asset.id.startsWith('illustration/summer-'))
  .map(asset => [asset.id.slice('illustration/summer-'.length), assetUrl(asset.id)]))

const gallery = assetCatalog.list({ kind: 'cg' })
  .map(asset => ({
    id: asset.id.replace('cg/', ''),
    title: asset.title ?? asset.id,
    src: assetUrl(asset.id),
    thumbnail: asset.variants?.thumbnail?.objectKey
      ? objectUrl(asset.variants.thumbnail.objectKey)
      : assetUrl(asset.id),
    alt: asset.alt ?? asset.title ?? asset.id,
    chapterId: asset.chapterId,
  }))

const audioAssets = Object.fromEntries(assetCatalog.list({ kind: 'bgm' })
  .map(asset => [
    asset.id,
    {
      src: assetUrl(asset.id),
      kind: 'bgm' as const,
      title: asset.title,
      sha256: asset.sha256,
      mime: asset.mimeType,
    },
  ]))

export default defineAdvConfig({
  theme: 'default',
  viewportFit: 'responsive',
  // This production uses the DOM stage. Load only visible scenes and cast variants.
  preload: { type: 'chapter', budgetBytes: 64 * 1024 ** 2 },
  themeConfig: {
    cutaways,
    ui: {
      colorScheme: 'dark',
      tokens: {
        '--adv-c-primary': '#ffda8d',
        '--adv-c-bg-alt': '#0d1832',
        '--adv-c-text': '#fff9ed',
        '--adv-c-text-2': '#cad5e6',
        '--adv-c-focus': '#ffe1a1',
        '--adv-theme-night': '#090f24',
        '--adv-theme-paper': '#fff9ed',
        '--adv-theme-star': '#ffda8d',
        '--adv-theme-starlight': '#ace4f4',
        '--adv-font-serif': '"Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif',
        '--adv-dialog-bg': 'linear-gradient(transparent, rgb(8 13 33 / 82%) 31%, #090f24 100%) no-repeat bottom',
        '--adv-dialog-color': '#fff9ed',
        '--adv-dialog-name-color': '#ffda8d',
        '--adv-dialog-text-shadow': '0 1px 5px #05081b',
        '--adv-control-color': '#fff9ed',
        '--adv-control-hover-bg': 'rgb(10 19 42 / 70%)',
        '--adv-control-active-bg': '#ffe1a1',
        '--adv-control-active-color': '#11162e',
        '--adv-choice-bg': '#101933',
        '--adv-choice-hover-bg': '#202f51',
        '--adv-choice-color': '#fff9ed',
        '--adv-choice-border': '#949fc0',
        '--adv-choice-radius': '4px',
      },
    },
  },
  pages: {
    start: {
      bg: cover,
    },
  },
  plugins: [
    starMap({ tolerance: 0.82 }),
    civilization({ defaultLevel: 1 }),
  ],
  features: {
    babylon: false,
    pixi: false,
  },
  gameConfig: {
    ...gameSettings,
    cover,
    gallery: {
      id: 'hamster',
      version: 1,
      allowDownload: true,
      items: gallery,
    },
    audio: { assets: audioAssets },
    chapters: gameSettings.chapters.map(chapter => ({
      ...chapter,
      nodes: chapter.nodes.map(node => ({ ...node, type: 'fountain' as const })),
    })),
    characters,
    scenes,
  },
})
