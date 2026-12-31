#!/usr/bin/env node
import { run } from '../../src/private/manage.mjs';
import pkg from './package.json' with { type: 'json' };
run('fundlix-dsh-memory', pkg.version);
