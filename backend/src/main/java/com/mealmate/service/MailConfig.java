package com.mealmate.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;

import java.util.Properties;

/**
 * JavaMailSender using the normalized password. Gmail app passwords are often
 * pasted as "abcd efgh ijkl mnop"; SMTP AUTH would reject the spaces, so the
 * sender bean itself must carry the stripped value (not just MailService's
 * configuration check).
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(MailProperties.class)
@ConditionalOnProperty(prefix = "spring.mail", name = "host")
public class MailConfig {

    @Bean
    @ConditionalOnMissingBean(JavaMailSender.class)
    JavaMailSender javaMailSender(MailProperties properties) {
        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(properties.getHost());
        if (properties.getPort() != null) sender.setPort(properties.getPort());
        sender.setUsername(properties.getUsername());
        sender.setPassword(MailService.normalizePassword(properties.getHost(), properties.getPassword()));
        sender.setProtocol(properties.getProtocol() == null ? "smtp" : properties.getProtocol());
        if (properties.getDefaultEncoding() != null)
            sender.setDefaultEncoding(properties.getDefaultEncoding().name());
        if (properties.getProperties() != null && !properties.getProperties().isEmpty()) {
            Properties javaMail = new Properties();
            javaMail.putAll(properties.getProperties());
            sender.setJavaMailProperties(javaMail);
        }
        return sender;
    }
}
