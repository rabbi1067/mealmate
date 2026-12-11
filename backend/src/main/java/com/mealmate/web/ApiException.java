package com.mealmate.web;

public class ApiException extends RuntimeException {
    public final int status;
    public final String code;
    public ApiException(int status, String code, String message) {
        super(message); this.status = status; this.code = code;
    }
    public static ApiException bad(String msg) { return new ApiException(400, "VALIDATION_ERROR", msg); }
    public static ApiException forbidden(String msg) { return new ApiException(403, "FORBIDDEN", msg); }
    public static ApiException notFound(String what) { return new ApiException(404, "NOT_FOUND", what + " not found."); }
    public static ApiException conflict(String msg) { return new ApiException(409, "CONFLICT", msg); }
    public static ApiException unauthorized(String msg) { return new ApiException(401, "UNAUTHORIZED", msg); }
}
