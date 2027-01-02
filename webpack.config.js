const path = require('path');
const zlib = require('zlib');
const CopyPlugin = require('copy-webpack-plugin');
const {CleanWebpackPlugin} = require('clean-webpack-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const ESLintPlugin = require('eslint-webpack-plugin');
const TerserPlugin = require('terser-webpack-plugin');

const childProcess = require('child_process');
const {readTitle} = require('./tools/title');
const makeGardenPage = require('./abyssal-garden/bridge/page');
const {DefinePlugin} = require("webpack");
const COMMIT_SHA = process.env.SOURCE_COMMIT || process.env.GITHUB_SHA || childProcess.execSync('git rev-parse HEAD').toString().trim();
const COMMIT_BRANCH = process.env.COOLIFY_BRANCH || process.env.GITHUB_REF_NAME || childProcess.execSync("git rev-parse --abbrev-ref HEAD").toString().trim();
const VERSION = require('./package.json').version;
// shown on screen: day of the commit in Taiwan and its short hash, for example "12-25 · a1b2c3d"
const COMMIT_DAY = new Date(childProcess.execSync('git log -1 --format=%ct').toString() * 1000 + 8 * 3600e3).toISOString().slice(5, 10);
// when this build was made, Taiwan time: 關於 shows it
const BUILD_DATE = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
// the name of the game (#767): written into the pages and scripts that are copied as they are
const Title = readTitle();
const withTitle = (content, from) => /\.(html|js|webmanifest)$/.test(from)
	? content.toString().replace(/__GAME_NAME__/g, () => Title.name) : content;

// the modules of /street/, each still a file of its own, without long names and comments (#1194)
const shrinkStreet = async (content, from) => {
	const text = withTitle(content, from);

	if (!/\.js$/.test(from)) {
		return text;
	}

	// what has to stay with the code: licences
	const {code} = await TerserPlugin.terserMinify({[from]: text.toString()}, undefined, {
		module: true, format: {comments: /licen[cs]e|copyright|MIT/i}
	});

	return code;
};

// the same file, a smaller download: the repository keeps it as the library has it
const gzipModels = (content, from) => /\.glb$/.test(from) ? zlib.gzipSync(content, {level: 9}) : content;

// three.js has its extras only with all their comments: still a module of its own, with the same imports, a smaller download
const smaller = async (content, from, module = true) => {
	const {code, errors} = await TerserPlugin.terserMinify({[from]: content.toString()}, undefined, {module});

	if (!code) {
		throw new Error(`${from}: ${errors}`);
	}

	return code;
};

// pages with their script inside: that script as small as the others
const shrinkPage = async (content, from) => {
	const parts = withTitle(content, from).split(/(<script(?![^>]*\bsrc=)[^>]*>)([^]*?)(<\/script>)/);

	for (let i = 1; i < parts.length; i += 4) {
		const type = /\btype=["']?([^"'\s>]+)/.exec(parts[i])?.[1] ?? 'text/javascript';

		if (type === 'module' || type === 'text/javascript') {
			parts[i + 1] = await smaller(parts[i + 1], from, type === 'module');
		}
	}

	return parts.join('');
};

const versionScript = content => content.toString().replace('__BUILD__', () => JSON.stringify({
	version: `${COMMIT_DAY} · ${COMMIT_SHA.slice(0, 7)}`,
	changes: require('./src/changes.json').slice(0, 5)
}));

// Taipei 101 (#462): its files are encrypted. A key that does not open them counts as no key, so the map keeps its own
// buildings there
const LANDMARK_KEY = (() => {
	const key = process.env.LANDMARK_KEY || '';

	try {
		const data = require('fs').readFileSync(path.join(__dirname, 'src/resources/landmarks-enc/taipei_101_far.glb.enc'));
		const decipher = require('crypto').createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64'), data.subarray(0, 12));
		decipher.setAuthTag(data.subarray(-16));
		decipher.update(data.subarray(12, -16));
		decipher.final();
		console.log('LANDMARK_KEY opens the landmarks');

		return key;
	} catch {
		console.warn(key ? 'LANDMARK_KEY does not open the landmarks: left out' : 'No LANDMARK_KEY: no landmarks');

		return '';
	}
})();

module.exports = (env, argv) => ([{
	entry: './src/app/partmoorBootstrap.ts',
	output: {
		filename: './js/index.[contenthash].js',
		path: path.resolve(__dirname, 'build')
	},
	performance: {
		maxEntrypointSize: 8000000,
		maxAssetSize: 8000000
	},
	optimization: {
		minimizer: [
			// not esbuild: it keeps the unused exports of packages, which put 8000 unused icons in the first download
			new TerserPlugin({
				exclude: /^street\//, // browser modules: `shrinkStreet`
				// the code is written for es2020 already; a second look finds what the first one left
				terserOptions: {ecma: 2020, compress: {passes: 2}}
			})
		]
	},
	devServer: {
		hot: true
	},
	devtool: argv.mode === 'production' ? undefined : 'inline-source-map',
	plugins: [
		new CleanWebpackPlugin(),
		new HtmlWebpackPlugin({
			filename: 'index.html',
			template: './src/index.html',
			gameTitle: Title.full,
			minify: argv.mode === 'production'
		}),
		new MiniCssExtractPlugin(),
		new CopyPlugin({
			patterns: [
				{from: './src/resources/textures', to: path.resolve(__dirname, 'build/textures')},
				// the bundled copies of models, asked for only when R2 cannot be reached: gzipped (world/unzip.ts)
				{from: './src/resources/models', to: path.resolve(__dirname, 'build/models'), transform: gzipModels},
				{from: './src/resources/library', to: path.resolve(__dirname, 'build/library'), transform: gzipModels},
				{from: './src/resources/images', to: path.resolve(__dirname, 'build/images')},
				// all rights reserved, not MIT (LICENSE-RESERVED.md)
				// the line of the scenery train (#1163): only asked for when there is a train
				{from: './src/resources/train', to: path.resolve(__dirname, 'build/train')},
				// landmarks beside it (#1356): only asked for near them; index.json is in the program
				{from: './src/resources/landmarks', to: path.resolve(__dirname, 'build/landmarks'), filter: file => file.endsWith('.gz')},
				// names, numbers and places of the signs of the freeways, asked for near one (#1440)
				{from: './src/resources/highways.json', to: path.resolve(__dirname, 'build/highways.json')},
				{from: './src/resources/highwayGlyphs.json', to: path.resolve(__dirname, 'build/highwayGlyphs.json')},
				// the town borders of 「猜地點」 (#1100): only asked for in that mode
				{from: './src/resources/taiwanTowns.json', to: path.resolve(__dirname, 'build/guess/taiwanTowns.json')},
				{from: './src/resources/reserved', to: path.resolve(__dirname, 'build/reserved')},
				// what partmoor's loader falls back to without the CDN (app/three/outdoor.ts)
				{from: './partmoor/outdoor.js', to: path.resolve(__dirname, 'build/partmoor/outdoor.js')},
				// the world under water, a page of its own (#1118); asked for as one comes down to the water
				{from: './abyssal-garden/source/template.html', to: path.resolve(__dirname, 'build/garden/index.html'), transform: () => makeGardenPage()},
				{from: './abyssal-garden/LICENSE', to: path.resolve(__dirname, 'build/garden/LICENSE.txt'), toType: 'file'},
				// part of partmoor's concrete is rewritten from GroundsJS (#1375): its licence goes with the game
				{from: './partmoor/look/groundsjs.LICENSE', to: path.resolve(__dirname, 'build/licenses/groundsjs.txt'), toType: 'file'},
				// encrypted (#462); nothing asks for them without the key
				{from: './src/resources/landmarks-enc', to: path.resolve(__dirname, 'build/landmarks-enc')},
				{from: './src/street', to: path.resolve(__dirname, 'build/street'), transform: shrinkStreet},
				{from: './src/manifest.webmanifest', to: path.resolve(__dirname, 'build/manifest.webmanifest'), transform: withTitle},
				// VenGame reads it to know the author owns this site; keep it while the game is listed
				{from: './src/game-verify.txt', to: path.resolve(__dirname, 'build/game-verify.txt')},
				// which parts the game uses and its numbers, read by the game and models.html
				{from: './src/resources/config.json', to: path.resolve(__dirname, 'build/config.json')},
				// 984: the uncle's clothes in four steps, to look at on the test site. Goes away once the owner has chosen
				{from: './docs/shots/984-uncle.jpg', to: path.resolve(__dirname, 'build/shots/984-uncle.jpg')},
				{from: './src/models.html', to: path.resolve(__dirname, 'build/models.html'), transform: shrinkPage},
				{from: './src/board.html', to: path.resolve(__dirname, 'build/board.html'), transform: shrinkPage},
				{from: './src/licenses.html', to: path.resolve(__dirname, 'build/licenses.html'), transform: withTitle},
				{from: './src/version.js', to: path.resolve(__dirname, 'build/version.js'), transform: versionScript},
				// what is deployed now: an open game asks for this to know whether it is the newest (關於 → 版本)
				{from: './package.json', to: path.resolve(__dirname, 'build/version.json'), transform: () => JSON.stringify({commit: COMMIT_SHA, date: BUILD_DATE})},
				{from: './node_modules/three/build/three.module.min.js', to: path.resolve(__dirname, 'build/street/three')},
				...['loaders/GLTFLoader.js', 'objects/Sky.js', 'utils/BufferGeometryUtils.js'].map(file => ({
					from: `./node_modules/three/examples/jsm/${file}`, to: path.resolve(__dirname, `build/street/three/addons/${file}`), transform: smaller
				}))
			]
		}),
		// NO_LINT=1 where `npm run lint` looks at the same code beside it (#1104)
		...(process.env.NO_LINT ? [] : [new ESLintPlugin({
			context: './src',
			extensions: ['ts', 'tsx']
		})]),
		new DefinePlugin({
			COMMIT_SHA: JSON.stringify(COMMIT_SHA),
			COMMIT_BRANCH: JSON.stringify(COMMIT_BRANCH),
			VERSION: JSON.stringify(VERSION),
			BUILD_DATE: JSON.stringify(BUILD_DATE),
			GAME_NAME: JSON.stringify(Title.name),
			TITLE_SIGN: `(${JSON.stringify(Title.sign)})`,
			LANDMARK_KEY: JSON.stringify(LANDMARK_KEY)
		})
	],
	module: {
		rules: [
			{
				// styles written in the code: the same change as in the style sheets
				test: /\.[jt]sx?$/,
				include: [path.resolve(__dirname, 'src/app'), path.resolve(__dirname, 'partmoor')],
				loader: path.resolve(__dirname, 'tools/turn-loader.js'),
				enforce: 'pre'
			}, {
				// the bundled copy of the map code as text: the page hands it to the workers (docs/mapmoor-release.md)
				test: path.resolve(__dirname, 'mapmoor/mapmoor.js'),
				type: 'asset/source'
			}, {
				test: /\.css$/i,
				use: [MiniCssExtractPlugin.loader, 'css-loader']
			}, {
				test: /\.s[ac]ss$/i,
				use: [
					'style-loader',
					{
						loader: 'css-loader',
						options: {
							importLoaders: 2,
							modules: true,
							url: false
						},
					},
					path.resolve(__dirname, 'tools/turn-loader.js'),
					'sass-loader'
				],
				sideEffects: true
			}, {
				test: /\.[jt]sx?$/,
				exclude: path.resolve(__dirname, 'mapmoor/mapmoor.js'),
				loader: 'esbuild-loader',
				options: {
					target: 'es2020',
					tsconfig: argv.mode === 'production' ? 'tsconfig.prod.json' : 'tsconfig.json'
				}
			},
		]
	},
	resolve: {
		extensions: ['.ts', '.js', '.tsx'],
		alias: {
			'~': path.resolve(__dirname, 'src'),
			// the map's new engine; /street/ keeps the older three.js it was made with
			'three/webgpu$': 'three-webgpu/webgpu',
			'three/tsl$': 'three-webgpu/tsl',
			'three/addons': 'three-webgpu/addons'
		},
		fallback: {
			url: require.resolve('url'),
			path: require.resolve('path-browserify'),
			fs: false,
		}
	}
}]);
