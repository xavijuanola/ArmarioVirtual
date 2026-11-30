.PHONY: dev test build preview

dev:
	cd app && npm run dev -- --host 0.0.0.0

test:
	cd app && npm test

build:
	cd app && npm run build

preview:
	cd app && npm run build && npm run preview -- --host 0.0.0.0 --port 4173 --strictPort
