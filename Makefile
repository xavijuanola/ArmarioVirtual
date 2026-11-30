.PHONY: dev dev-app processor processor-dev test test-app test-processor build preview users user-add user-code user-remove service-install service-logs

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

# People who can use this PC (tokens in processor/data/users.json).
USERS = cd processor && uv run python -m armario_processor.users

users:
	$(USERS) list

user-add:      # make user-add NAME=mama  -> prints the connection code to send them
	$(USERS) add $(NAME)

user-code:     # make user-code NAME=mama
	$(USERS) code $(NAME)

user-remove:   # make user-remove NAME=mama
	$(USERS) remove $(NAME)

# Start the processor automatically (systemd user service, no sudo). Listens on 127.0.0.1 only:
# phones reach it through `tailscale serve --https=8443 8000`.
UNIT = $(HOME)/.config/systemd/user/armario-processor.service

service-install:
	mkdir -p $(dir $(UNIT))
	printf '%s\n' '[Unit]' 'Description=Armario processor (local ML for the Armario app)' 'After=network-online.target' '' \
	  '[Service]' 'WorkingDirectory=$(CURDIR)/processor' \
	  'ExecStart=$(shell which uv) run --frozen uvicorn armario_processor.main:create_app --factory --host 127.0.0.1 --port 8000' \
	  'Restart=on-failure' 'RestartSec=5' 'Environment=PYTHONUNBUFFERED=1' '' '[Install]' 'WantedBy=default.target' > $(UNIT)
	systemctl --user daemon-reload
	systemctl --user enable --now armario-processor
	systemctl --user --no-pager status armario-processor | head -5

service-logs:
	journalctl --user -u armario-processor -f
