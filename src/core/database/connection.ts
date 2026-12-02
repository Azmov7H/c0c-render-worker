import mongoose from 'mongoose';
import { env } from '../config/env';
import { logger } from '../../shared/utils/logger';

export const connectDatabase = async (): Promise<void> => {
    try {
        mongoose.set('strictQuery', true);
        const conn = await mongoose.connect(env.MONGODB_URI, {
            maxPoolSize: 5,
            serverSelectionTimeoutMS: 15000,
            socketTimeoutMS: 45000,
            retryWrites: true,
            retryReads: true,
        });
        logger.info(`MongoDB connected: ${conn.connection.host}`);
    } catch (error) {
        logger.error('MongoDB connection failed:', error);
        process.exit(1);
    }
};

export const disconnectDatabase = async (): Promise<void> => {
    try {
        await mongoose.connection.close();
        logger.info('MongoDB connection closed');
    } catch (error) {
        logger.error('Error closing MongoDB connection:', error);
    }
};
