import readline from 'readline'

import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'

/**
 * 合并 row_XX 文件夹中所有 PNG 图片，每个文件夹拼成一行，最终生成 merged.png
 * @param {string} baseDir
 */
async function mergeImageRows(baseDir) {
  const dirList = await fs.readdir(baseDir)

  // 过滤 row_00 ~ row_99
  const rowFolders = dirList
    .filter(name => /^row_\d+$/.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)[0])
      const nb = parseInt(b.match(/\d+/)[0])
      return na - nb
    })

  const rowBuffers = []
  let finalWidth = 0
  let totalHeight = 0

  for (const rowName of rowFolders) {
    const rowPath = path.join(baseDir, rowName)
    const files = (await fs.readdir(rowPath, { withFileTypes: true }))
      .filter(f => f.isFile() && f.name.toLowerCase().endsWith('.png'))
      .map(f => f.name)
      .sort()

    if (files.length === 0) {
      console.warn(`⚠️  ${rowName} 中没有 PNG 文件，跳过`)
      continue
    }

    const images = await Promise.all(
      files.map(async file => {
        const imgPath = path.join(rowPath, file)
        try {
          const img = sharp(imgPath)
          const meta = await img.metadata()
          if (!meta.width || !meta.height) {
            console.warn(`⚠️  图片尺寸为0，跳过: ${imgPath}`)
            return null
          }
          const buf = await img.ensureAlpha().toBuffer()
          return { buf, width: meta.width, height: meta.height }
        } catch (err) {
          console.warn(`⚠️  无法读取图片，跳过: ${imgPath}`)
          return null
        }
      })
    )

    const validImages = images.filter(Boolean)
    if (validImages.length === 0) {
      console.warn(`⚠️  ${rowName} 中无有效 PNG 图片，跳过`)
      continue
    }

    const rowHeight = Math.max(...validImages.map(i => i.height))
    const rowWidth = validImages.reduce((sum, img) => sum + img.width, 0)
    finalWidth = Math.max(finalWidth, rowWidth)

    const composite = []
    let x = 0
    for (const img of validImages) {
      composite.push({ input: img.buf, top: 0, left: x })
      x += img.width
    }

    const rowBuffer = await sharp({
      create: {
        width: rowWidth,
        height: rowHeight,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(composite)
      .png()
      .toBuffer()

    rowBuffers.push({ buffer: rowBuffer, height: rowHeight })
    totalHeight += rowHeight
  }

  if (rowBuffers.length === 0) {
    console.error('❌ 没有可合并的图片行，生成失败')
    return
  }

  const finalImage = sharp({
    create: {
      width: finalWidth,
      height: totalHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })

  const composite = []
  let y = 0
  for (const row of rowBuffers) {
    composite.push({ input: row.buffer, top: y, left: 0 })
    y += row.height
  }

  const outputPath = path.join(baseDir, 'merged.png')
  await finalImage.composite(composite).png().toFile(outputPath)
  console.log('✅ 合并完成:', outputPath)
}

function promptInput(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  return new Promise(resolve =>
    rl.question(question, answer => {
      rl.close()
      resolve(answer.trim())
    })
  )
}

async function startREPL() {
  console.log('📦 合并工具已启动。输入文件夹路径开始处理，输入 "exit" 退出。')

  while (true) {
    const inputDir = await promptInput('\n📂 输入路径: ')

    if (!inputDir || inputDir.toLowerCase() === 'exit') {
      console.log('👋 已退出')
      process.exit(0)
    }

    try {
      await mergeImageRows(inputDir)
    } catch (err) {
      console.error('❌ 合并失败:', err.message)
    }
  }
}

if (process.argv[1] === path.resolve(process.argv[1])) {
  startREPL()
}

export { mergeImageRows }
