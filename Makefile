# Sets up a clone for development. Everything else is a notch Target:
# `notch project` lists them (`notch workspace` in a Workspace) and
# `notch run <target>` runs them.
.DEFAULT_GOAL := dev-setup
.PHONY: dev-setup

# The hooks path comes first, so it is set even when an install fails.
dev-setup:
	@git config core.hooksPath .githooks
	@bash scripts/install-notch.sh
	@dir="$${NOTCH_INSTALL_DIR:-$$HOME/.local/bin}"; \
	case ":$$PATH:" in \
		*":$${dir%/}:"* | *":$${dir%/}/:"*) ;; \
		*) echo "warning: $$dir is not on the PATH" >&2 ;; \
	esac
	@npm ci
