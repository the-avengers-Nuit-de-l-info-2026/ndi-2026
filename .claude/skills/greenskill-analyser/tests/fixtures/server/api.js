import fs from 'node:fs'
export const handler = (req, res) => res.end(fs.readFileSync('data.json')) // GS-NODE-001
