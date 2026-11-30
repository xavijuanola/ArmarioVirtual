.PHONY: dev dev-app processor processor-dev test test-app test-processor build preview

PROCESSOR = cd processor && uv run uvicorn armario_processor.main:create_app --factory --host 0.0.0.0 --port 8000

# App (Vite, :5173) + processor (FastAPI, :8000) together; Ctrl-C stops both.
dev:
	$(MAKE) -j2 dev-app processor-dev

dev-app:
	cd app && npm run dev -- --host 0.0.0.0

processor-dev:
	$(PROCESSOR) --reload --reload-dir armario_processor

# Processor alone, no reload (use with `make preview`).
processor:
	$(PROCESSOR)

test: test-app test-processor

test-app:
	cd app && npm test

test-processor:
	cd processor && uv run pytest -q

build:
	cd app && npm run build

preview:
	cd app && npm run build && npm run preview -- --host 0.0.0.0 --port 4173 --strictPort
