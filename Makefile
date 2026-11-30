.PHONY: dev test build preview

dev:
	cd app && npm run dev -- --host

test:
	cd app && npm test

build:
	cd app && npm run build

preview:
	cd app && npm run build && npm run preview -- --host
