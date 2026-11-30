.PHONY: dev test build

dev:
	cd app && npm run dev -- --host

test:
	cd app && npm test

build:
	cd app && npm run build
