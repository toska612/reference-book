import {execFileSync} from "node:child_process"
import {mkdirSync} from "node:fs"
if(process.platform!=='darwin')throw Error('Auf einem Mac mit Xcode Command Line Tools ausführen.')
mkdirSync('build',{recursive:true})
execFileSync('xcrun',['swiftc','-O','mac/Print.swift','-o','build/BuchPrint'],{stdio:'inherit'})
