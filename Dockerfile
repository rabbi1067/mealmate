# ============================================================
# MealMate Backend — Root Dockerfile for Render Deployments
# Build context is the project root; backend sources live in backend/.
# No secrets in this image: every credential is injected by Render
# through environment variables at runtime (see render.yaml / README).
# ============================================================

FROM maven:3.9-eclipse-temurin-21-alpine AS build
WORKDIR /workspace

# Maven settings: Google Maven Central mirror + retry handling,
# prevents HTTP 429 (Too Many Requests) from Maven Central on Render.
COPY settings.xml /root/.m2/settings.xml
COPY settings.xml ./settings.xml
COPY backend/pom.xml ./pom.xml

RUN mvn dependency:go-offline -B -s settings.xml \
      -Dmaven.wagon.http.retryHandler.count=5 \
      -Dmaven.wagon.http.serviceUnavailableRetryHandler.count=5 \
      -Dhttp.keepAlive=false || true

COPY backend/src ./src
RUN mvn clean package -DskipTests -Dmaven.test.skip=true -B -s settings.xml \
      -Dmaven.wagon.http.retryHandler.count=5 \
      -Dmaven.wagon.http.serviceUnavailableRetryHandler.count=5 \
      -Dhttp.keepAlive=false

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN apk add --no-cache curl \
 && addgroup -S mealmate \
 && adduser -S mealmate -G mealmate

COPY --from=build /workspace/target/mealmate-backend-1.0.0.jar app.jar
USER mealmate

# Render injects PORT (10000 by default); the app binds ${PORT}.
ENV PORT=10000 \
    SPRING_PROFILES_ACTIVE=prod \
    JAVA_OPTS="-Xms64m -Xmx220m -XX:MaxMetaspaceSize=175m -XX:+UseContainerSupport -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError"
EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-10000}/actuator/health" | grep -q UP || exit 1

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar app.jar"]
