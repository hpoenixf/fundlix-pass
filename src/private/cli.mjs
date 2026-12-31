#!/usr/bin/env node
import { run } from './manage.mjs';
import pkg from '../../package.json' with { type: 'json' };
run('fundlix-pass-memory', pkg.version);
