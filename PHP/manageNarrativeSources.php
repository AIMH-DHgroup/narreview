<?php
require('api_helpers.php');
ensure_session_started();
require('PgConn.php');

$context = resolve_narrative_context_from_request(array(
	'method' => 'POST',
	'id_keys' => array('idNarra', 'idNarr', 'id'),
	'subject_keys' => array('subjectId', 'subject'),
));
$narrationRow = narration_row_by_id($context['idNarration']);
if ($narrationRow === null) {
	json_error_response('Narration not found', 404);
}
$context['storageUser'] = resolve_storage_user_for_narration($context['idNarration'], $context['loginUser']);
$context['subjectId'] = strtolower((string) $narrationRow['subject']);
$context['tableName'] = narrative_table_name($context['idNarration'], $context['storageUser'], $context['subjectId']);

function source_storage_directory($context) {
	$storageUser = (string) $context['storageUser'];
	$idNarration = (string) $context['idNarration'];
	if (!preg_match('/^[A-Za-z0-9._-]+$/D', $storageUser) || $storageUser === '.' || $storageUser === '..'
		|| !preg_match('/^[0-9]+$/D', $idNarration)) {
		json_error_response('Invalid narrative storage path', 400);
	}

	$documentsDirectory = app_root_path() . DIRECTORY_SEPARATOR . 'Documents';
	$directory = $documentsDirectory . DIRECTORY_SEPARATOR . $storageUser . DIRECTORY_SEPARATOR . $idNarration;
	if (!is_dir($directory) && !mkdir($directory, 0770, true) && !is_dir($directory)) {
		error_log('Could not create narrative source directory.');
		json_error_response('Could not create source storage directory', 500);
	}
	if (!is_writable($directory)) {
		json_error_response('Source storage directory is not writable', 500);
	}

	return array(
		'directory' => $directory,
		'relativeDirectory' => 'Documents/' . $storageUser . '/' . $idNarration,
	);
}

function narrative_source_storage_extension($filename) {
	$extension = pathinfo($filename, PATHINFO_EXTENSION);
	$allowedExtensions = array(
		'pdf', 'doc', 'docx', 'dot', 'dotx', 'odt', 'rtf',
		'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp',
		'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'avif', 'heic', 'heif',
	);

	return in_array(strtolower($extension), $allowedExtensions, true) ? $extension : false;
}

function source_table_identifier($tableName) {
	if (!preg_match('/^[A-Za-z0-9_.-]+$/D', (string) $tableName)) {
		json_error_response('Invalid narrative database table', 400);
	}
	return '"' . str_replace('"', '""', $tableName) . '"';
}

function fetch_locked_narrative_info($tableIdentifier) {
	$result = pg_query_params('SELECT value FROM ' . $tableIdentifier . ' WHERE id = $1 FOR UPDATE', array('A1'));
	if ($result === false) {
		error_log('Could not read narrative info while managing source files: ' . pg_last_error());
		return false;
	}

	$row = pg_fetch_assoc($result);
	pg_free_result($result);
	if (!$row) {
		return false;
	}

	$info = json_decode($row['value'], true);
	return is_array($info) ? $info : false;
}

function save_narrative_info_sources($tableIdentifier, $info) {
	$json = json_encode($info, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
	if ($json === false) {
		error_log('Could not encode narrative info while managing source files: ' . json_last_error_msg());
		return false;
	}

	$result = pg_query_params(
		'UPDATE ' . $tableIdentifier . ' SET value = $1::jsonb WHERE id = $2',
		array($json, 'A1')
	);
	if ($result === false) {
		error_log('Could not save narrative sources: ' . pg_last_error());
		return false;
	}

	$updated = pg_affected_rows($result) === 1;
	pg_free_result($result);
	return $updated;
}

function rollback_source_operation() {
	$result = pg_query('ROLLBACK');
	if ($result !== false) {
		pg_free_result($result);
	}
}

function discard_uploaded_source($path) {
	if (file_exists($path) && !unlink($path)) {
		error_log('Could not remove an uploaded narrative source after its database save failed.');
	}
}

$action = post_param('action', '');
if ($action !== 'upload' && $action !== 'delete') {
	json_error_response('Unsupported narrative source action', 400);
}

$storage = source_storage_directory($context);
$tableIdentifier = source_table_identifier($context['tableName']);

if ($action === 'upload') {
	if (!isset($_FILES['sourceFile']) || !is_array($_FILES['sourceFile'])) {
		json_error_response('No source file was uploaded', 400);
	}

	$file = $_FILES['sourceFile'];
	if (!isset($file['error']) || $file['error'] !== UPLOAD_ERR_OK
		|| !isset($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
		json_error_response('Source file upload failed', 400, array(
			'code' => isset($file['error']) ? $file['error'] : UPLOAD_ERR_NO_FILE,
		));
	}

	$originalName = basename(str_replace('\\', '/', isset($file['name']) ? (string) $file['name'] : ''));
	$originalName = preg_replace('/[\x00-\x1F\x7F]/', '', $originalName);
	$originalName = trim($originalName, " .");
	if ($originalName === '' || $originalName === '.' || $originalName === '..') {
		json_error_response('Invalid source filename', 400);
	}
	if (strlen($originalName) > 240) {
		json_error_response('Source filename is too long', 400);
	}
	$storedExtension = narrative_source_storage_extension($originalName);
	if ($storedExtension === false) {
		json_error_response('Unsupported file type. Please upload an image, PDF, or Word/Office document.', 400);
	}
	$citation = post_param('citation', '');
	if (!is_string($citation)) {
		json_error_response('Invalid document citation', 400);
	}
	$citation = trim($citation);

	do {
		$storedName = 'source-' . bin2hex(random_bytes(16)) . '.' . $storedExtension;
		$absolutePath = $storage['directory'] . DIRECTORY_SEPARATOR . $storedName;
	} while (file_exists($absolutePath));

	if (!move_uploaded_file($file['tmp_name'], $absolutePath)) {
		error_log('Could not move uploaded narrative source into storage.');
		json_error_response('Could not store source file', 500);
	}

	$source = array(
		'name' => $originalName,
		'path' => $storage['relativeDirectory'] . '/' . $storedName,
		'citation' => $citation,
	);

	if (pg_query('BEGIN') === false) {
		discard_uploaded_source($absolutePath);
		json_error_response('Could not start source save transaction', 500);
	}

	$info = fetch_locked_narrative_info($tableIdentifier);
	if ($info === false) {
		rollback_source_operation();
		discard_uploaded_source($absolutePath);
		json_error_response('Narrative info was not found or is invalid', 500);
	}

	if (!isset($info['narrativeSources']) || !is_array($info['narrativeSources'])) {
		$info['narrativeSources'] = array();
	}
	$info['narrativeSources'][] = $source;

	if (!save_narrative_info_sources($tableIdentifier, $info)) {
		rollback_source_operation();
		discard_uploaded_source($absolutePath);
		json_error_response('Could not save narrative source metadata', 500);
	}

	if (pg_query('COMMIT') === false) {
		rollback_source_operation();
		discard_uploaded_source($absolutePath);
		json_error_response('Could not commit narrative source metadata', 500);
	}

	json_response(array('ok' => true, 'source' => $source, 'narrativeSources' => $info['narrativeSources']));
}

if ($action === 'delete') {
	$relativePath = (string) post_param('path', '');
	$expectedPrefix = $storage['relativeDirectory'] . '/';
	if (strpos($relativePath, $expectedPrefix) !== 0) {
		json_error_response('Invalid source path', 400);
	}

	$storedName = substr($relativePath, strlen($expectedPrefix));
	if (!preg_match('/^source-[a-f0-9]{32}\.(?:bin|pdf|doc|docx|dot|dotx|odt|rtf|xls|xlsx|ods|ppt|pptx|odp|txt|csv|md|jpe?g|png|gif|webp|bmp|tiff?|avif|heic|heif|mp3|wav|ogg|m4a|mp4|m4v|mov|avi|mkv|webm|zip|7z|rar|tar|gz|bz2)$/Di', $storedName)) {
		json_error_response('Invalid source filename', 400);
	}

	$absolutePath = $storage['directory'] . DIRECTORY_SEPARATOR . $storedName;
	$realDirectory = realpath($storage['directory']);
	$realFile = realpath($absolutePath);
	if (is_link($absolutePath) || $realDirectory === false || $realFile === false
		|| dirname($realFile) !== $realDirectory || !is_file($realFile)) {
		json_error_response('Source file was not found', 404);
	}

	$tableBackup = $absolutePath . '.delete-' . bin2hex(random_bytes(8));
	if (pg_query('BEGIN') === false) {
		json_error_response('Could not start source deletion transaction', 500);
	}

	$info = fetch_locked_narrative_info($tableIdentifier);
	if ($info === false || !isset($info['narrativeSources']) || !is_array($info['narrativeSources'])) {
		rollback_source_operation();
		json_error_response('Narrative source metadata was not found or is invalid', 500);
	}

	$sourceIndex = null;
	foreach ($info['narrativeSources'] as $index => $source) {
		if (is_array($source) && isset($source['path']) && $source['path'] === $relativePath) {
			$sourceIndex = $index;
			break;
		}
	}
	if ($sourceIndex === null) {
		rollback_source_operation();
		json_error_response('Source is not associated with this narrative', 404);
	}

	if (!rename($absolutePath, $tableBackup)) {
		rollback_source_operation();
		json_error_response('Could not remove source file from storage', 500);
	}

	array_splice($info['narrativeSources'], $sourceIndex, 1);
	if (!save_narrative_info_sources($tableIdentifier, $info)) {
		rollback_source_operation();
		if (!rename($tableBackup, $absolutePath)) {
			error_log('Could not restore a narrative source after its metadata save failed.');
		}
		json_error_response('Could not save narrative source removal', 500);
	}

	if (pg_query('COMMIT') === false) {
		rollback_source_operation();
		if (!rename($tableBackup, $absolutePath)) {
			error_log('Could not restore a narrative source after its metadata transaction failed.');
		}
		json_error_response('Could not commit narrative source removal', 500);
	}

	if (!unlink($tableBackup)) {
		error_log('Narrative source metadata was removed, but its stored file could not be deleted.');
		json_error_response('Source was unlinked from the narrative, but its file could not be fully deleted', 500, array(
			'code' => 'cleanup_pending',
			'sourceRemoved' => true,
			'narrativeSources' => $info['narrativeSources'],
		));
	}

	json_response(array('ok' => true, 'narrativeSources' => $info['narrativeSources']));
}

