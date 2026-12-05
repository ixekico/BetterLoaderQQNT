const path = require('node:path');
require('./migration.js').migrate(path.join(LiteLoader.path.data, 'mspring-theme'), value => LiteLoader.api.config.set('mspring-theme', value));
