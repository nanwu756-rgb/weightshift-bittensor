import {generate} from './gate-cases.mjs'
if (process.argv.length>3||process.argv[2]&&process.argv[2]!=='--write')throw Error('Use --write or no arguments')
generate(process.argv[2]==='--write')
