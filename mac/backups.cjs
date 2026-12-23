const fs = require('node:fs/promises')
const { createReadStream, constants } = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const path = require('node:path')

async function digest(file) {
  const sha = createHash('sha256')
  for await (const chunk of createReadStream(file, { flags: constants.O_RDONLY | constants.O_NOFOLLOW }))
    sha.update(chunk)
  return sha.digest('hex')
}

// The renderer receives an opaque folder ID, never a writable path.
module.exports = function backups(profile) {
  const pref = path.join(profile, 'backup-folder.json')
  async function selected() {
    try {
      return JSON.parse(await fs.readFile(pref, 'utf8'))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
  return {
    async choose(dir) {
      const root = await fs.realpath(dir)
      const before = await selected()
      const id = before?.root === root ? before.id : randomUUID()
      const tmp = pref + '.' + randomUUID()
      await fs.writeFile(tmp, JSON.stringify({ root, id }), { mode: 0o600, flag: 'wx' })
      await fs.rename(tmp, pref)
      return JSON.stringify({ id, name: path.basename(root) })
    },
    async store({ name, folder, digest: expected }, source) {
      const conf = await selected()
      if (
        !conf ||
        conf.id !== folder ||
        !/^Buch-[a-zA-Z0-9ÄÖÜäöüß _-]+-[0-9a-f]{32}\.zip$/.test(name) ||
        !/^[0-9a-f]{64}$/.test(expected) ||
        (await fs.realpath(conf.root)) !== conf.root
      )
        throw Error('Bitte den Sicherungsordner erneut auswählen.')
      const dest = path.join(conf.root, name)
      if (!source) {
        // A renamed, replaced or externally edited archive is never pruned.
        const stat = await fs.lstat(dest).catch((e) => {
          if (e.code !== 'ENOENT') throw e
        })
        if (stat?.isFile() && (await digest(dest)) === expected) await fs.unlink(dest)
        return ''
      }
      await fs.copyFile(source, dest, constants.COPYFILE_EXCL)
      const handle = await fs.open(dest, constants.O_RDWR | constants.O_NOFOLLOW)
      try {
        await handle.sync()
      } finally {
        await handle.close()
      }
      if ((await digest(dest)) !== expected) throw Error('Die neue ZIP konnte nicht geprüft werden.')
      return ''
    },
  }
}
