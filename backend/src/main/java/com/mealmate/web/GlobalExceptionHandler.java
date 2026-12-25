package com.mealmate.web;

import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;

import java.util.LinkedHashMap;
import java.util.Map;

/** Every error leaves as {error:{code,message,fields?}} — never a stack trace. */
@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    static Map<String, Object> body(String code, String message, Map<String, String> fields) {
        Map<String, Object> err = new LinkedHashMap<>();
        err.put("code", code); err.put("message", message);
        if (fields != null && !fields.isEmpty()) err.put("fields", fields);
        return Map.of("error", err);
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Map<String, Object>> api(ApiException e) {
        return ResponseEntity.status(e.status).body(body(e.code, e.getMessage(), null));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<Map<String, Object>> validation(MethodArgumentNotValidException e) {
        Map<String, String> fields = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors().forEach(f -> fields.putIfAbsent(f.getField(),
                f.getDefaultMessage() == null ? "Invalid value." : f.getDefaultMessage()));
        return ResponseEntity.badRequest().body(body("VALIDATION_ERROR", "Please fix the highlighted fields.", fields));
    }

    @ExceptionHandler(ConstraintViolationException.class)
    ResponseEntity<Map<String, Object>> constraint(ConstraintViolationException e) {
        Map<String, String> fields = new LinkedHashMap<>();
        e.getConstraintViolations().forEach(v -> {
            String path = v.getPropertyPath() == null ? "" : v.getPropertyPath().toString();
            String name = path.contains(".") ? path.substring(path.lastIndexOf('.') + 1) : path;
            if (name.isBlank()) name = "request";
            fields.putIfAbsent(name, v.getMessage() == null ? "Invalid value." : v.getMessage());
        });
        return ResponseEntity.badRequest().body(body("VALIDATION_ERROR", "Please fix the highlighted fields.", fields));
    }

    @ExceptionHandler(HandlerMethodValidationException.class)
    ResponseEntity<Map<String, Object>> methodValidation(HandlerMethodValidationException e) {
        return ResponseEntity.badRequest().body(body("VALIDATION_ERROR", "Please fix the highlighted fields.", null));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<Map<String, Object>> integrity(DataIntegrityViolationException e) {
        log.warn("Data integrity violation: {}", e.getMostSpecificCause().getClass().getSimpleName());
        return ResponseEntity.badRequest().body(body("VALIDATION_ERROR", "Invalid or conflicting data.", null));
    }

    @ExceptionHandler({DataAccessResourceFailureException.class, QueryTimeoutException.class})
    ResponseEntity<Map<String, Object>> busy(Exception e) {
        // Pool exhaustion, a stalled Supabase socket or a query timeout is a
        // transient overload condition, not a bug: return a retryable 503 with
        // a stable code instead of hanging until the client gives up.
        log.warn("Database temporarily unavailable: {}", e.getClass().getSimpleName());
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(body("SERVER_BUSY", "The server is busy right now. Please try again shortly.", null));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class,
            IllegalArgumentException.class})
    ResponseEntity<Map<String, Object>> badInput(Exception e) {
        return ResponseEntity.badRequest().body(body("VALIDATION_ERROR", "Malformed request.", null));
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Map<String, Object>> unexpected(Exception e) {
        log.error("Unhandled error", e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(body("INTERNAL_ERROR", "Something went wrong. Please try again.", null));
    }
}
