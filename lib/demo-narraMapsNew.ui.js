"use strict";

// Builder UI module.
// Depends on globals from toolNew.html and builder modules loaded after/alongside it.

var sessionHeartbeatTimer = null;
var sessionHeartbeatInFlight = false;
var sessionHeartbeatExpired = false;

function reportExpiredSession() {
	if (sessionHeartbeatExpired) {
		return;
	}

	sessionHeartbeatExpired = true;
	if (sessionHeartbeatTimer !== null) {
		window.clearInterval(sessionHeartbeatTimer);
		sessionHeartbeatTimer = null;
	}
	showAlert(
		"session-expired",
		"Your session has expired. Changes may not have been saved. Keep this page open and do not reload it.",
		"warning",
		10000
	);
}

function sendSessionHeartbeat() {
	if (sessionHeartbeatInFlight || sessionHeartbeatExpired) {
		return;
	}

	sessionHeartbeatInFlight = true;
	apiJsonRequest({
		type: "POST",
		url: API.sessionKeepAlive,
		cache: false,
		data: {},
		success: function(response) {
			sessionHeartbeatInFlight = false;
			if (!response || response.ok !== true) {
				console.error("Session heartbeat returned an unexpected response:", response);
			}
		},
		error: function(response) {
			sessionHeartbeatInFlight = false;
			if (response.status === 401) {
				reportExpiredSession();
			} else {
				logAjaxError(response);
			}
		}
	});
}

function startSessionHeartbeat() {
	if (sessionHeartbeatTimer !== null) {
		window.clearInterval(sessionHeartbeatTimer);
	}
	sessionHeartbeatExpired = false;
	sendSessionHeartbeat();
	sessionHeartbeatTimer = window.setInterval(sendSessionHeartbeat, 5 * 60 * 1000);
}

function getNarrativeRequestData(extraData) {
	var data = Object.assign({
		idNarra: narra.id_n,
		idNarr: narra.id_n,
		subjectId: narra.subjectID,
		subject: narra.subjectID,
		dbusername: narra.id_n && narra.user && narra.dbName ? narra.id_n + narra.user + '-' + narra.dbName : undefined,
		dbname: narra.dbName,
		dbuser: narra.user,
		dbIdNarra: narra.id_n
	}, extraData || {});

	Object.keys(data).forEach(function(key) {
		if (data[key] === undefined || data[key] === null) {
			delete data[key];
		}
	});

	return data;
}

function logAjaxError(response) {
	console.log(JSON.stringify(response));
	if (response.status === 401) {
		reportExpiredSession();
	}
}

function setMapPreviewLoading(isLoading) {
	$('#visMapButton span').toggle(!isLoading);
	$('#mapPreviewLoading').toggle(isLoading);
	$('#visMapButton').attr('aria-busy', String(isLoading));
}

function apiJsonRequest(options) {
	return $.ajax({
		type: options.type || "GET",
		url: options.url,
		dataType: options.dataType || "JSON",
		data: options.data || {},
		cache: options.cache,
		contentType: options.contentType,
		processData: options.processData,
		success: options.success || function() {},
		error: options.error || logAjaxError
	});
}

function dismissTransientUi(preserveEntityDetails) {
	if (preserveEntityDetails) hideNonEntityPopovers();
	else hideAllPopovers();
	$('.radioEntityBtn').prop('checked', false);
	resetEntityPopover();
	hideEntityPopover();
}

function makeCopyCoordsButtonMarkup(buttonId, value, qid, label) {
	var actionNames = { lat: 'Copy latitude', long: 'Copy longitude', pol: 'Copy polygon coordinates' };
	return $("<button type='button' class='btn btn-default btn-copy-coors js-copy-coors'>")
		.attr({ "aria-label": actionNames[value], id: buttonId, "data-copy-type": value,
			"data-qid": qid, "data-copy-value": getCopyValueForEntity(value, qid) })
		.append("<i class='fa-regular fa-copy' aria-hidden='true'></i>").prop("outerHTML") +
		$("<label class='radioButtonText radioEntities'>").attr("for", buttonId).text(label).prop("outerHTML");
}

function getCopyValueForEntity(whatToCopy, qid) {
	// Snapshot the value into the button markup so copy still works
	// even if the popover content is rebuilt asynchronously.
	var item = narra.items[qid] || {};
	if (whatToCopy === 'pol') {
		return item.coordinatesPolygon || "";
	}

	if (typeof item.coordinatesPoint !== "string") {
		return "";
	}

	var matches = item.coordinatesPoint.match(/-?\d+(\.\d+)?/g);
	if (!matches || matches.length < 2) {
		return "";
	}

	if (whatToCopy === 'lat') {
		return matches[1] || "";
	}

	if (whatToCopy === 'long') {
		return matches[0] || "";
	}

	return "";
}

function makePointCopyMarkup(qid) {
	return "<br><h5 class='showEntity-title'>Copy the coordinates to the clipboard</h5>" + makePointCopyContentMarkup(qid);
}

function makePointCopyContentMarkup(qid) {
	return "<div class='div-copy-coors' id='copy-point'><div id='div-copy-lat' class='div-copy-coors'>" +
		makeCopyCoordsButtonMarkup('btn-copy-coors-lat' + qid, 'lat', qid, 'Latitude') +
		"</div><div id='div-copy-long' class='div-copy-coors'>" +
		makeCopyCoordsButtonMarkup('btn-copy-coors-long' + qid, 'long', qid, 'Longitude') +
		"</div></div>";
}

function makePolygonCopyMarkup(qid) {
	return "<br><h5 class='showEntity-title'>Copy the coordinates to the clipboard</h5>" + makePolygonCopyContentMarkup(qid);
}

function makePolygonCopyContentMarkup(qid) {
	return "<div class='div-copy-coors' id='copy-pol'>" +
		makeCopyCoordsButtonMarkup('btn-copy-pol' + qid, 'pol', qid, 'Polygon') +
		"</div>";
}

var entityDetailsLifecycleBound = false;
var entityDescriptionHandlerBound = false;
function bindEntityDetailsLifecycle() {
	if (entityDetailsLifecycleBound) return;
	entityDetailsLifecycleBound = true;
	window.addEventListener('click', function(event) {
		var target = event.target;
		var detailTip = target.closest && target.closest('.popover.data-entity-details');
		if (detailTip) return;
		if (target.closest && target.closest('#event-sidebar-toggle, #leftNav .toggle-btn-entities, #searchInput')) return;
		var trigger = target.closest && target.closest('.data');
		document.querySelectorAll('.popover.data-entity-details.in').forEach(function(tip) {
			var instance = $(tip).data('bs.popover');
			if (instance && instance.$element[0] !== trigger) {
				closeEntityDetailsPopover(instance.$element, false);
			}
		});
	}, true);
	$(document).off('click.nrEntityBrowserLayout', '#event-sidebar-toggle, #leftNav .toggle-btn-entities')
		.on('click.nrEntityBrowserLayout', '#event-sidebar-toggle, #leftNav .toggle-btn-entities', positionActiveEntityPopovers);
	$(document).off('input.nrEntityBrowserSearch keyup.nrEntityBrowserSearch', '#searchInput')
		.on('input.nrEntityBrowserSearch keyup.nrEntityBrowserSearch', '#searchInput', positionActiveEntityPopovers);
	window.addEventListener('keydown', function(event) {
		if (event.key !== 'Escape') return;
		var active = document.activeElement;
		var tip = active && active.closest && active.closest('.popover.data-entity-details');
		if (!tip) {
			document.querySelectorAll('.popover.data-entity-details.in').forEach(function(candidate) {
				var instance = $(candidate).data('bs.popover');
				if (instance && instance.$element[0] === active) tip = candidate;
			});
		}
		if (!tip) return;
		var instance = $(tip).data('bs.popover');
		if (!instance) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		closeEntityDetailsPopover(instance.$element, true);
	}, true);
	window.addEventListener('resize', function() {
		positionActiveEntityPopovers();
	});
	window.addEventListener('scroll', function() {
		positionActiveEntityPopovers();
	});
}

function bindDynamicUiEvents() {
    // Keep existing div/clone contracts; activate their existing click handlers.
    var iconSpacePressed = new WeakSet();
    $(document).on('keydown keyup', 'div.deleteButton[role="button"]', function(event) {
        if (event.target !== this || (event.key !== 'Enter' && event.key !== ' ')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        var disabled = $(this).attr('aria-disabled') === 'true' || $(this).hasClass('disabledButton');
        if (disabled) {
            iconSpacePressed.delete(this);
            return;
        }
        if (event.repeat || (event.originalEvent && event.originalEvent.repeat)) {
            return;
        }
        if (event.key === ' ' && event.type === 'keydown') {
            iconSpacePressed.add(this);
        } else if (event.key === ' ' && iconSpacePressed.delete(this)) {
            this.click();
        } else if (event.key === 'Enter' && event.type === 'keydown') {
            this.click();
        }
    });
    $(document).on('focusout', 'div.deleteButton[role="button"]', function() {
        iconSpacePressed.delete(this);
    });

	$(document).off('click.nrEntityDetailsClose', '.js-close-popover')
	.on('click.nrEntityDetailsClose', '.js-close-popover', function(event) {
		event.preventDefault();
		event.stopImmediatePropagation();
		event.stopPropagation();
		var $popover = $(this).closest('.popover');
		if ($popover.length && $popover.attr('id')) {
			var instance = $popover.data('bs.popover');
			if (instance && $popover.hasClass('data-entity-details')) {
				closeEntityDetailsPopover(instance.$element, true);
			} else {
				$('[aria-describedby="' + $popover.attr('id') + '"]').popover('hide');
			}
		} else {
			hideAllPopovers();
		}
	});

	$(document).on('mouseenter', '.js-tooltip-entity-link', function() {
		$(this).tooltip();
		$(this).tooltip('show');
	});

	$(document).on('click', '.js-delete-narrative', function(event) {
		event.stopPropagation();
		deleteNarrative(this.id);
	});

	$(document).off('click.nrPopoverCopy', '.js-copy-coors').on('click.nrPopoverCopy', '.js-copy-coors', function() {
		copyToClipboard($(this).attr('data-copy-type'), $(this).attr('data-qid'), this.id, $(this).attr('data-copy-value'));
	});

	$(document).off('click.nrPopoverDelete', '.js-delete-entity').on('click.nrPopoverDelete', '.js-delete-entity', function(event) {
		event.preventDefault();
		event.stopPropagation();
		deleteEntity($(this).attr('data-qid'));
	});

	$(document).off('click.nrPopoverImageRequest', '.js-image-request').on('click.nrPopoverImageRequest', '.js-image-request', function(event) {
		event.preventDefault();
		event.stopPropagation();
		$(this).toggle();
		$(this).parent().next().toggle().css('display', 'inline-block');
		imageRequest($(this).attr('data-qid'), $(this));
	});

	$(document).off('keydown.nrPopoverDescription', '.popoverDesc').on('keydown.nrPopoverDescription', '.popoverDesc', function(event) {
		if (event.which === 13) {
			event.preventDefault();
			$(this).blur();
		}
	});

	if (!entityDescriptionHandlerBound) {
		entityDescriptionHandlerBound = true;
		$(document).off('blur.nrEntityDescription', '.popoverDesc')
			.on('blur.nrEntityDescription', '.popoverDesc', function() {
				setDescription($(this).attr('data-qid'), $(this).text());
			});
	}

	bindEntityDetailsLifecycle();

	$(document).on('change', '.radioEntityBtn', function() {
		addEntityListener(this);
	});

	$(document).on('click', '#addEntityButton', function() {
		// Validation failure must leave the open form and its values available.
		addEntityFromIdOrURI();
	});

	$(document).on('click', '.data', function(event) {
		if ($(this).attr('data-builder-click') === '1') {
			dataDivClick($(this), $(this).attr('data-without-arrow') === '1', event);
		}
	});

	$(document).on('click', '.js-show-modal-tooltip', function(event) {
		event.preventDefault();
		showModalTooltip($(this));
	});

	$(document).on('click', '#selectCoverImage', function() {
		var coverImgInput = document.getElementById('coverImgInput');
		coverImgInput.click();
		addImageListener(coverImgInput);
	});

	$(document).on('click', '#spoiler-cover-image', function() {
		showCoverImage($('#arrow-cover-image'));
	});

	$(document).on('change', '.js-switch-image', function() {
		switchImage($(this).val(), $(this).attr('data-slide-id'));
	});

	$(document).off('click.nrPopoverReplaceImage', '.js-replace-image').on('click.nrPopoverReplaceImage', '.js-replace-image', function(event) {
		replaceImage($(event.target));
	});

	$(document).off('change.nrPopoverUploadImage', '.js-upload-image-input').on('change.nrPopoverUploadImage', '.js-upload-image-input', function(event) {
		loadImageFromFile(event.target);
	});

	$(document).off('click.nrPopoverOpenFile', '.js-open-file-input').on('click.nrPopoverOpenFile', '.js-open-file-input', function(event) {
		$(event.target).siblings('input').first().click();
	});

	$(document).on('mouseenter', '.js-digobj-tooltip', function() {
		displayDigObjTooltip($(this));
	});

	$(document).on('click', '.remove-image', function() {
		removeImage(this);
	});
}

var editorControlAccessibilityBound = false;

function isGraphActionLoading() {
	var loading = document.getElementById('loading');
	// Read the loader's own display, even if its settings menu is closed.
	return !!loading && !loading.hidden && window.getComputedStyle(loading).display !== 'none';
}

function editorControlHasBlockingState(control) {
	return control.classList.contains('disabledButton')
		|| control.classList.contains('disabled')
		|| control.hasAttribute('disabled')
		|| control.getAttribute('aria-busy') === 'true'
		|| (control.id === 'addButton' && control.classList.contains('add-button-active'))
		|| (control.id === 'publish-story-container' && isGraphActionLoading());
}

function bindEditorControlAccessibility() {
	if (editorControlAccessibilityBound) {
		return;
	}
	editorControlAccessibilityBound = true;
	var selector = '#addButton, #saveButton, #cancelButton, #visMapButton, #publish-story-container, #exportOWLButton, #exportButton, #leftNav > .toggle-btn-entities, #plusButton';
	var controls = document.querySelectorAll(selector);
	var pressed = new WeakMap();
	function syncControl(control) {
		var blocked = editorControlHasBlockingState(control);
		control.setAttribute('aria-disabled', String(blocked));
		if (blocked) {
			pressed.delete(control);
		}
		if (control.classList.contains('toggle-btn-entities')) {
			control.setAttribute('aria-pressed', String(control.classList.contains('add-button-active-entities')));
		}
	}
	function isBlocked(control) {
		return editorControlHasBlockingState(control) || control.getAttribute('aria-disabled') === 'true';
	}
	function handleKey(event) {
		var control = event.currentTarget;
		if (event.target !== control || event.defaultPrevented || event.isComposing
			|| event.altKey || event.ctrlKey || event.metaKey
			|| (event.key !== 'Enter' && event.key !== ' ')) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (isBlocked(control)) {
			pressed.delete(control);
			return;
		}
		if (event.type === 'keydown') {
			if (event.repeat || pressed.has(control)) {
				return;
			}
			pressed.set(control, event.key);
			if (event.key === 'Enter') {
				control.click();
			}
		} else if (pressed.get(control) === event.key) {
			pressed.delete(control);
			if (event.key === ' ' && document.activeElement === control) {
				control.click();
			}
		}
	}
	var observer = new MutationObserver(function(records) {
		records.forEach(function(record) { syncControl(record.target); });
	});
	controls.forEach(function(control) {
		control.setAttribute('role', 'button');
		control.setAttribute('tabindex', '0');
		syncControl(control);
		observer.observe(control, { attributes: true, attributeFilter: ['class', 'disabled', 'aria-busy'] });
		control.addEventListener('keydown', handleKey);
		control.addEventListener('keyup', handleKey);
		control.addEventListener('blur', function() { pressed.delete(control); });
	});
	// A busy action keeps its action name when the visible label is hidden.
	document.getElementById('visMapButton').setAttribute('aria-label', 'Map Preview');
	document.getElementById('publish-story-container').setAttribute('aria-label', 'Create Graph');
	document.getElementById('plusButton').setAttribute('aria-label', 'New entity');
	function syncGraphBusy() {
		var graph = document.getElementById('publish-story-container');
		var busy = String(isGraphActionLoading());
		if (graph.getAttribute('aria-busy') !== busy) {
			graph.setAttribute('aria-busy', busy);
		}
		syncControl(graph);
	}
	var loading = document.getElementById('loading');
	if (loading) {
		new MutationObserver(syncGraphBusy).observe(loading, { attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
	}
	syncGraphBusy();
	window.addEventListener('blur', function() { pressed = new WeakMap(); });
	// Capture before existing click callbacks, including mouse and synthetic clicks.
	document.addEventListener('click', function(event) {
		var control = event.target.closest && event.target.closest(selector);
		if (control && isBlocked(control)) {
			pressed.delete(control);
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}, true);
}

function bindStaticUiEvents() {
	bindEditorControlAccessibility();
	function hideThreeDSubtypeSelector() {
		$('#event-type-buttons').css('display', 'flex');
		$('#three-d-event-options').hide();
	}

	function showThreeDSubtypeSelector() {
		$('#event-type-buttons').hide();
		$('#three-d-event-options').css('display', 'flex');
	}

	$(document).on('click', '.js-hide-popovers', function(event) {
		if (event.target !== this) {
			return;
		}
		dismissTransientUi();
	});

	$('.js-hide-popovers').off('scroll.nrTransientUi').on('scroll.nrTransientUi', function(event) {
		if ($(event.target).closest('#controls, #workspace').length) {
			if (this.id === 'controls' || this.id === 'workspace') {
				positionActiveEntityPopovers();
				dismissTransientUi(true);
			}
			return;
		}
		dismissTransientUi();
	});

	$('#settingsDropdown').on('click', function(event) {
		if ($(event.target).closest('#settingsMenu').length) {
			return;
		}

		var menu = $('#settingsMenu');
		var button = $('#settingsButton');
		var isExpanded = button.attr('aria-expanded') === 'true';
		menu.prop('hidden', isExpanded);
		button.attr('aria-expanded', String(!isExpanded));
	});
	$(document).on('click', function(event) {
		if (!$(event.target).closest('.settings-dropdown').length) {
			$('#settingsMenu').prop('hidden', true);
			$('#settingsButton').attr('aria-expanded', 'false');
		}
	});
	$(document).on('keydown', function(event) {
		if (event.key === 'Escape' && !$('#settingsMenu').prop('hidden')) {
			$('#settingsMenu').prop('hidden', true);
			$('#settingsButton').attr('aria-expanded', 'false').trigger('focus');
		}
	});
	$(document).on('visibilitychange', function() {
		if (!document.hidden) {
			sendSessionHeartbeat();
		}
	});
	$(window).on('focus', sendSessionHeartbeat);

	$('#event-sidebar-toggle').on('click', function() {
		var sidebar = document.getElementById('sidebar');
		setEventSidebarCollapsed(!sidebar.classList.contains('is-collapsed'));
	});

	$('#buttonSaveTitle').on('click', confirmUpdateTitle);
	$('#cover-page').on('click', confirmCoverPage);
	$('#narrative-sources').on('click', function() {
		$(this).tooltip('hide');
		showNarrativeSourcesModal();
	});
	$('#addButton').on('click', function() {
		setCurrentTimelineEvent(null);
		switchContainerEventType(false, true);
	});
	$('#saveButton').on('click', function() {
		var $saveButton = $(this).prop("disabled", true);
		var finishSave = function(evid) {
			$saveButton.prop("disabled", false);
			displayEvent(undefined, evid);
		};
		var evid = saveEvent(undefined, false, {
			onSaved: finishSave,
			onUnchanged: finishSave,
			onError: function() {
				$saveButton.prop("disabled", false);
			}
		});
		if (evid === undefined) {
			$saveButton.prop("disabled", false);
		}
	});
	$('#cancelButton').on('click', confirmReset);
	$('#visMapButton').on('click', function() {
		setMapPreviewLoading(true);

		var workspace = $("#workspace");
		var currentEventId = workspace.attr("data-evid");
		var currentEventIsSaved = workspace.css("display") !== "none"
			&& currentEventId
			&& narra.events[currentEventId] !== undefined;
		var startFromEvent = null;

		var publishMapPreview = function() {
			publishNarration(1, currentEventIsSaved ? currentEventId : null);
		};

		if (currentEventIsSaved && !checkNewChanges.call(this)) {
			var evid = saveEvent(undefined, false, {
				onSaved: publishMapPreview,
				onUnchanged: publishMapPreview,
				onError: function() {
					setMapPreviewLoading(false);
				}
			});
			if (evid === undefined) {
				setMapPreviewLoading(false);
			}
			return;
		}

		publishMapPreview();
	});
	$('#exportOWLButton').on('click', downloadOwl);
	$('#publish-story-container').on('click', function() {
		publishNarration();
	});
	$('#account-btn').on('click', function() {
		toggleArrow($('#arrow-panel'));
	});
	$('#account-list').on('hidden.bs.dropdown', function() {
		$('#arrow-panel').removeClass('fa-caret-down').addClass('fa-caret-right');
	});
	$('#logout-link').on('click', confirmLogout);
	$('#map-event').on('click', function() {
		hideThreeDSubtypeSelector();
		loadEventType('map', false, false);
		$('#workspace').attr('data-evid', nextEvid());
	});
	$('#object3d-event').on('click', function() {
		showThreeDSubtypeSelector();
	});
	$('#three-d-back-event').on('click', function() {
		hideThreeDSubtypeSelector();
	});
	$('#sketchfab-option-event').on('click', function() {
		hideThreeDSubtypeSelector();
		loadEventType('sketchfab', false, false);
		$('#workspace').attr('data-evid', nextEvid());
	});
	$('#aton-option-event').on('click', function() {
		hideThreeDSubtypeSelector();
		loadEventType('Aton', false, false);
		$('#workspace').attr('data-evid', nextEvid());
	});
	$('#slide-event').on('click', function() {
		hideThreeDSubtypeSelector();
		loadEventType('slide', false, false);
		$('#workspace').attr('data-evid', nextEvid());
	});
	$('#change-event-type').on('click', function() {
		var isItalian = narra.currentLang === 'it';
		var options = [
			"<label><input type='radio' name='change-event-type-option' value='map' " + (formType === 'map' ? "checked" : "") + "> " + (isItalian ? "Map" : "Map") + "</label><br>",
			"<span>" + (isItalian ? "Modello 3D:" : "3D Model:") + "</span><br>",
			"<label><input type='radio' name='change-event-type-option' value='sketchfab' " + (formType === 'sketchfab' ? "checked" : "") + "> Sketchfab</label><br>",
			"<label><input type='radio' name='change-event-type-option' value='Aton' " + (formType === 'Aton' ? "checked" : "") + "> Aton</label><br>",
			"<label><input type='radio' name='change-event-type-option' value='slide' " + (formType === 'slide' ? "checked" : "") + "> Slide</label>"
		].join("");
		showModal(
			isItalian ? "Cambia tipo di evento" : "Change event type",
			"<span id='change-event-type-options' role='radiogroup' aria-label='Event type'>" + options + "</span>",
			isItalian ? "Annulla" : "Cancel",
			isItalian ? "Conferma" : "Confirm",
			function() {},
			function() {
				var selectedType = $("#change-event-type-options input:checked").val();
				if (selectedType) {
					changeWorkspaceEventType(selectedType);
				}
			}
		);
	});
	$('#selectEventLocalBackgroundImage').on('click', function() {
		document.getElementById('backImgInput').click();
	});
	$('#selectEventLocalImage').on('click', function() {
		document.getElementById('eventImageInput').click();
	});
	$('#add-image-icon').on('click', function() {
		addImageGroup(false);
	});
	$('#openPopupSearchCoordinates').on('click', openPopupMap);
	$('#openPopupDrawPolygon').on('click', function() {
		window.open('HTML/drawPolygons.html', 'Draw_Polygons', 'width=900,height=700');
	});

	if (typeof narraAtonEditor !== 'undefined') {
		narraAtonEditor.init();
	}
	if (typeof narraMapEditor !== 'undefined') {
		narraMapEditor.init();
	}
	if (typeof narraSketchfabEditor !== 'undefined') {
		narraSketchfabEditor.init();
	}

	bindDynamicUiEvents();
}
